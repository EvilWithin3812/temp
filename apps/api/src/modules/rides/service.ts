import type { CreateRideInput, JoinRequest, MyJoinRequest, Ride, RideMember, RideStatus } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { DmDirectory } from '../chat';
import type { NotificationSender, RideSubject } from '../notifications';
import type { RidesRepository } from './repository';
import { transitionSeatRequest } from './requestState';
import { transitionRide } from './rideState';
import type { RideRecord, RideSummary, SeatRequestRecord } from './types';
import type { StatsCounter } from '../stats';

export type SeatDecision = 'accept' | 'decline';

/** Rides more than this long past departure drop out of the list (docs/TECH.md → Ride). */
export const RIDE_LIST_GRACE_MS = 2 * 60 * 60 * 1000;

/**
 * Rides (docs/TECH.md → Rides API rows, State machines → Ride, Seat request). Owned by the rides
 * module: only this service changes a ride's or a seat request's status, and only through
 * `transitionRide` / `transitionSeatRequest`.
 *
 * - No group chat: "Ask for a seat" files a seat request and opens a DM with the owner (via chat's
 *   `DmDirectory`). The owner accepts (one seat taken) or declines; the rider can withdraw while
 *   `requested`, leave once `accepted` (before departure), and ask again after
 *   declined/withdrawn/left while the ride is `open`.
 * - Leaving frees the seat: a `full` ride goes back to `open` in the same locked transaction.
 *   Requests auto-declined when it filled stay `declined` (those riders may ask again now).
 * - `seatsTotal` counts the owner. Taking the last seat makes the ride `full` and, in the same
 *   transaction, declines every other waiting request (`declinedBecauseFull`).
 * - Once a ride isn't `open`, only DMs with accepted riders can still be written in (`canReply`,
 *   read by chat through its `RideSubjects` port).
 * - "Upcoming" = open, full or closed, and departing less than `RIDE_LIST_GRACE_MS` ago.
 * - Privacy: rides and ride DMs show first names only, never an enrollment number. People are
 *   author ids (`viewer.authorId`), never account ids.
 * - The bell (through `NotificationSender`, after the change commits, never failing it): a new
 *   seat request rings the owner; accepting or declining (auto-declines too) rings the rider. Each
 *   links to the DM and names the ride (destination and time), never a person.
 * - Staff and faculty: unlike Buy & Sell, nothing in Rides shows an enrollment number, so staff
 *   (who have none) may offer and ask for seats like students. No `viewer.enrollment` check.
 */
export interface RidesService {
  /** Upcoming rides, soonest first (full ones included). */
  list(viewer: Viewer): Promise<Ride[]>;
  /** 404 unknown. */
  get(viewer: Viewer, rideId: string): Promise<Ride>;
  /** Owner = viewer. 400 unless `departAt` is a future time and `windowEnd` (if given) isn't before it. */
  create(viewer: Viewer, input: CreateRideInput): Promise<Ride>;
  /** "Ask for a seat": seat request + DM. 404 unknown, 403 own, 409 not open (no DM); idempotent while requested/accepted. */
  requestSeat(viewer: Viewer, rideId: string): Promise<{ conversationId: string }>;
  /** Owner only (404 for anyone else); must be `requested` (409); accept needs `open` (409). */
  decide(viewer: Viewer, requestId: string, decision: SeatDecision): Promise<void>;
  /** The rider only (404 otherwise); must be `requested` (409). */
  withdraw(viewer: Viewer, requestId: string): Promise<void>;
  /**
   * "Leave this ride": my `accepted` seat request → `left`, freeing the seat (a `full` ride goes
   * back to `open`). 404 unknown ride; 403 my own ride (the owner has no seat to leave); 409 unless
   * I'm accepted, or once the ride has departed or is closed/cancelled/completed.
   */
  leave(viewer: Viewer, rideId: string): Promise<void>;
  /** Upcoming rides I own or was accepted into, soonest first. */
  mine(viewer: Viewer): Promise<Ride[]>;

  // For the chat module (its `RideSubjects` port).
  getSummary(rideId: string): Promise<RideSummary | null>;
  /** The rider's seat request on the ride, if they ever asked. */
  getRequestOf(rideId: string, riderAuthorId: string): Promise<JoinRequest | null>;
  /** Whether the DM between the owner and this rider can still be written in: ride `open`, or the rider accepted. */
  canReply(rideId: string, riderAuthorId: string): Promise<boolean>;
}

export interface RidesServiceDeps {
  repo: RidesRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  dms: DmDirectory;
  /** Admin page counters: rides, seats filled, rides filled up, Rides opened. */
  stats: StatsCounter;
  /** The bell: seat requests and decisions. */
  notifications: NotificationSender;
  now: Clock;
}

/** Owner + accepted riders. */
const seatsTaken = (r: RideRecord) => 1 + r.acceptedCount;

/** My side of a request as the Ride card shows it: withdrawn or left reads as never asked. */
function myRequestOf(r: SeatRequestRecord | undefined): MyJoinRequest {
  if (!r || r.status === 'withdrawn' || r.status === 'left') return 'none';
  return r.status;
}

const toJoinRequest = (r: SeatRequestRecord): JoinRequest => ({
  id: r.id,
  status: r.status,
  declinedBecauseFull: r.declinedBecauseFull,
});

function parseTime(value: string, field: string): Date {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw new AppError('invalid', `${field}: not a valid time`);
  return at;
}

const notOpenMessage = (status: RideStatus) =>
  status === 'full' ? 'This ride is full' : "This ride isn't taking riders";

const rideSubject = (r: RideRecord): RideSubject => ({ kind: 'ride', destination: r.destination, departAt: r.departAt });

export function createRidesService({ repo, accounts, dms, stats, notifications, now }: RidesServiceDeps): RidesService {
  const listSince = () => new Date(now().getTime() - RIDE_LIST_GRACE_MS);
  const isUpcoming = (r: RideRecord) =>
    (r.status === 'open' || r.status === 'full' || r.status === 'closed') && r.departAt > listSince();
  const subjectOf = (rideId: string) => ({ kind: 'ride', id: rideId }) as const;

  async function toRides(viewer: Viewer, rows: RideRecord[]): Promise<Ride[]> {
    const ids = rows.map((r) => r.id);
    const others = rows.filter((r) => r.ownerAuthorId !== viewer.authorId);
    const [accepted, myRequests, myDms] = await Promise.all([
      repo.listAccepted(ids),
      repo.listRequestsByRider(viewer.authorId, others.map((r) => r.id)),
      dms.idsStartedBy(viewer.authorId, 'ride'),
    ]);
    const profiles = await accounts.getPublicProfiles([
      ...rows.map((r) => r.ownerAuthorId),
      ...accepted.map((q) => q.riderAuthorId),
    ]);
    const ridersByRide = new Map<string, string[]>();
    for (const q of accepted) ridersByRide.set(q.rideId, [...(ridersByRide.get(q.rideId) ?? []), q.riderAuthorId]);
    const requestByRide = new Map(myRequests.map((q) => [q.rideId, q]));

    return rows.flatMap((r) => {
      const owner = profiles.get(r.ownerAuthorId);
      if (!owner) return []; // owner unknown: don't show the ride
      const isMine = r.ownerAuthorId === viewer.authorId;
      // First names only (privacy): the owner first, then accepted riders in the order accepted.
      const members: RideMember[] = [{ name: owner.name, isOrganizer: true }];
      for (const riderId of ridersByRide.get(r.id) ?? []) {
        const rider = profiles.get(riderId);
        if (rider) members.push({ name: rider.name, isOrganizer: false });
      }
      const ride: Ride = {
        id: r.id,
        direction: r.direction,
        destination: r.destination,
        departAt: r.departAt.toISOString(),
        seatsTotal: r.seatsTotal,
        members,
        status: r.status,
        isMine,
        myRequest: isMine ? 'none' : myRequestOf(requestByRide.get(r.id)),
        conversationId: isMine ? null : (myDms.get(r.id) ?? null),
      };
      if (r.windowEnd !== null) ride.windowEnd = r.windowEnd.toISOString();
      if (r.note !== null) ride.note = r.note;
      if (r.meetPoint !== null) ride.meetPoint = r.meetPoint;
      return [ride];
    });
  }

  async function toRide(viewer: Viewer, row: RideRecord): Promise<Ride> {
    const [ride] = await toRides(viewer, [row]);
    if (!ride) throw new Error('Ride owner not found');
    return ride;
  }

  /** A request on a ride the viewer owns. Anyone else gets 404 (existence not revealed). */
  async function ownersRequest(viewer: Viewer, requestId: string): Promise<{ request: SeatRequestRecord; ride: RideRecord }> {
    const request = await repo.findRequest(requestId);
    const ride = request ? await repo.findRide(request.rideId) : null;
    if (!request || !ride || ride.ownerAuthorId !== viewer.authorId) throw new AppError('not_found', 'Request not found');
    return { request, ride };
  }

  const openDm = (viewer: Viewer, ride: RideRecord) =>
    dms.openFor({ subject: subjectOf(ride.id), starterAuthorId: viewer.authorId, ownerAuthorId: ride.ownerAuthorId });

  const changed = () => new AppError('conflict', 'This request changed meanwhile; refresh and try again');

  /** Rings the rider's bell about the owner's decision, linking to their DM with the owner. */
  const tellRider = (kind: 'ride_accepted' | 'ride_declined', ride: RideRecord, riderAuthorId: string) =>
    notifications.conversationEvent({
      kind,
      recipientAuthorId: riderAuthorId,
      actorAuthorId: ride.ownerAuthorId,
      about: async () => {
        const conversationId = await dms.findFor(subjectOf(ride.id), riderAuthorId);
        return conversationId ? { conversationId, subject: rideSubject(ride) } : null;
      },
    });

  return {
    async list(viewer) {
      const rides = await toRides(viewer, await repo.listUpcoming(listSince()));
      await stats.count('open.rides');
      return rides;
    },

    async get(viewer, rideId) {
      const row = await repo.findRide(rideId);
      if (!row) throw new AppError('not_found', 'Ride not found');
      return toRide(viewer, row);
    },

    async create(viewer, input) {
      const departAt = parseTime(input.departAt, 'departAt');
      if (departAt <= now()) throw new AppError('invalid', 'departAt: the ride must leave in the future');
      let windowEnd: Date | null = null;
      if (input.windowEnd !== undefined) {
        windowEnd = parseTime(input.windowEnd, 'windowEnd');
        if (windowEnd < departAt) throw new AppError('invalid', "windowEnd: can't be before departAt");
      }
      const row = await repo.insertRide({
        ownerAuthorId: viewer.authorId,
        direction: input.direction,
        destination: input.destination,
        departAt,
        windowEnd,
        seatsTotal: input.seatsTotal,
        note: input.note ? input.note : null,
        meetPoint: null,
        // seatsTotal counts the owner, so a 1-seat ride has no room from the start.
        status: input.seatsTotal <= 1 ? 'full' : 'open',
        createdAt: now(),
      });
      await stats.count('ride.created');
      return toRide(viewer, row);
    },

    async requestSeat(viewer, rideId) {
      const ride = await repo.findRide(rideId);
      if (!ride) throw new AppError('not_found', 'Ride not found');
      if (ride.ownerAuthorId === viewer.authorId) throw new AppError('forbidden', "You can't ask for a seat in your own ride");
      const existing = await repo.findRequestFor(rideId, viewer.authorId);
      // Idempotent: asking again while requested / accepted just reopens the DM.
      if (existing && (existing.status === 'requested' || existing.status === 'accepted')) return openDm(viewer, ride);

      // No new DM unless the ride is open.
      if (!isUpcoming(ride)) throw new AppError('conflict', 'This ride has already left or was cancelled');
      if (ride.status !== 'open') throw new AppError('conflict', notOpenMessage(ride.status));

      if (existing) {
        const next = transitionSeatRequest(existing.status, 'requested');
        if (!(await repo.updateRequestStatus(existing.id, existing.status, next, null))) throw changed();
      } else if (!(await repo.insertRequest({ rideId, riderAuthorId: viewer.authorId, createdAt: now() }))) {
        // Lost a race with a parallel "Ask for a seat" from the same rider: theirs created it (and rings the bell).
        const raced = await repo.findRequestFor(rideId, viewer.authorId);
        if (raced?.status !== 'requested') throw changed();
        return openDm(viewer, ride);
      }
      const dm = await openDm(viewer, ride);
      await notifications.conversationEvent({
        kind: 'ride_request',
        recipientAuthorId: ride.ownerAuthorId,
        actorAuthorId: viewer.authorId,
        about: async () => ({ conversationId: dm.conversationId, subject: rideSubject(ride) }),
      });
      return dm;
    },

    async decide(viewer, requestId, decision) {
      const { request, ride } = await ownersRequest(viewer, requestId);
      if (decision === 'decline') {
        const next = transitionSeatRequest(request.status, 'declined');
        if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
        await tellRider('ride_declined', ride, request.riderAuthorId);
        return;
      }
      transitionSeatRequest(request.status, 'accepted'); // 409 unless requested
      // Accept takes one seat; the last one makes the ride full and declines everyone still
      // waiting. One transaction with the ride locked, so concurrent accepts can't overfill it.
      // Returns the riders declined because the ride filled up (null if it didn't fill).
      const outcome = await repo.withLockedRide(ride.id, async (locked, tx) => {
        if (locked.status !== 'open') throw new AppError('conflict', notOpenMessage(locked.status));
        const at = now();
        if (!(await tx.updateRequestStatus(request.id, 'requested', 'accepted', at))) throw changed();
        if (seatsTaken(locked) + 1 < locked.seatsTotal) return { autoDeclined: null };
        const next = transitionRide(locked.status, 'full');
        if (!(await tx.updateRideStatus(locked.status, next))) throw changed();
        return { autoDeclined: await tx.declineWaiting(at) };
      });
      if (outcome === null) return; // the ride is gone
      // After the commit: a seat taken, and maybe the ride filled up.
      await stats.count('ride.seat_filled');
      if (outcome.autoDeclined) await stats.count('ride.full');
      await tellRider('ride_accepted', ride, request.riderAuthorId);
      for (const riderAuthorId of outcome.autoDeclined ?? []) await tellRider('ride_declined', ride, riderAuthorId);
    },

    async withdraw(viewer, requestId) {
      const request = await repo.findRequest(requestId);
      if (!request || request.riderAuthorId !== viewer.authorId) throw new AppError('not_found', 'Request not found');
      const next = transitionSeatRequest(request.status, 'withdrawn');
      if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
    },

    async leave(viewer, rideId) {
      const ride = await repo.findRide(rideId);
      if (!ride) throw new AppError('not_found', 'Ride not found');
      if (ride.ownerAuthorId === viewer.authorId) throw new AppError('forbidden', "You can't leave your own ride");
      const request = await repo.findRequestFor(rideId, viewer.authorId);
      if (request?.status !== 'accepted') throw new AppError('conflict', "You don't have a seat in this ride");
      // Re-checked under the lock: the ride (or my request) may change meanwhile.
      await repo.withLockedRide(ride.id, async (locked, tx) => {
        const at = now();
        if (locked.status !== 'open' && locked.status !== 'full') {
          throw new AppError('conflict', "This ride isn't taking riders any more");
        }
        if (locked.departAt <= at) throw new AppError('conflict', 'This ride has already left');
        const next = transitionSeatRequest(request.status, 'left');
        if (!(await tx.updateRequestStatus(request.id, 'accepted', next, at))) throw changed();
        if (locked.status === 'full') {
          const reopened = transitionRide(locked.status, 'open');
          if (!(await tx.updateRideStatus(locked.status, reopened))) throw changed();
        }
      });
    },

    async mine(viewer) {
      return toRides(viewer, await repo.listUpcomingFor(viewer.authorId, listSince()));
    },

    async getSummary(rideId) {
      const r = await repo.findRide(rideId);
      return r
        ? {
            id: r.id,
            direction: r.direction,
            destination: r.destination,
            departAt: r.departAt,
            seatsTotal: r.seatsTotal,
            seatsTaken: seatsTaken(r),
            status: r.status,
            ownerAuthorId: r.ownerAuthorId,
          }
        : null;
    },

    async getRequestOf(rideId, riderAuthorId) {
      const r = await repo.findRequestFor(rideId, riderAuthorId);
      return r ? toJoinRequest(r) : null;
    },

    async canReply(rideId, riderAuthorId) {
      const [ride, request] = await Promise.all([repo.findRide(rideId), repo.findRequestFor(rideId, riderAuthorId)]);
      if (!ride) return false;
      return ride.status === 'open' || request?.status === 'accepted';
    },
  };
}
