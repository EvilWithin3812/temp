import { CHAT_KEEP_AFTER_PLAN_MS, type CreateRideInput, type JoinRequest, type MyJoinRequest, type Ride, type RideStatus } from '@circle/shared';
import { campusWhen } from '../../campusTime';
import type { Clock } from '../../clock';
import type { LinkPreview } from '../../http/sharePage';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { DmDirectory } from '../chat';
import type { NotificationSender, RideSubject } from '../notifications';
import { createRideGroupChat, type RideGroupChat } from './groupChat';
import { acceptedByRide, rideMembers } from './members';
import type { LockedRideTx, RidesRepository } from './repository';
import { transitionSeatRequest } from './requestState';
import { transitionRide } from './rideState';
import type { RideRecord, RideSummary, SeatRequestRecord } from './types';
import { isUpcoming, RIDE_LIST_GRACE_MS } from './upcoming';
import type { StatsCounter } from '../stats';

export type SeatDecision = 'accept' | 'decline';

export { RIDE_LIST_GRACE_MS };

/**
 * Rides (docs/TECH.md → Rides API rows, State machines → Ride, Seat request, Ride group chat). Owned
 * by the rides module: only this service changes a ride's or a seat request's status, and only
 * through `transitionRide` / `transitionSeatRequest`.
 *
 * - "Ask for a seat" files a seat request and opens a private DM with the host (the ride's current
 *   owner, via chat's `DmDirectory`). The host accepts (one seat taken) or declines; the rider can
 *   withdraw while `requested`, leave once `accepted` (before departure), and ask again after
 *   declined/withdrawn/left while the ride is `open`.
 * - Group chat (`./groupChat`): the host and accepted riders. Accepting a rider adds them (event
 *   `joined`); leaving (`left`) or being removed (`removed`) takes them out at once. Each event is
 *   written in the same locked transaction as the change it records.
 * - The host can remove an accepted rider (before departure): `accepted → removed`, final. The seat
 *   frees up, and the rider can never ask for a seat in that ride again (403).
 * - The host can leave (before departure). With riders, the one accepted first becomes the host
 *   (`accepted → promoted`, `rides.owner_author_id` changes; events `left` then `host`); with none,
 *   the ride is `cancelled`. Either way every waiting request is declined
 *   (`declinedBecauseHostLeft`); asking again goes to the new host in a new DM (ride DMs are one per
 *   ride, rider and host). The old host has no seat any more and may ask for one like anyone.
 * - Leaving, a removal and a host leaving with riders free a seat: a `full` ride goes back to
 *   `open` in the same locked transaction (`closed` stays closed). Requests auto-declined when it
 *   filled stay `declined` (those riders may ask again now).
 * - `seatsTotal` counts the host. Taking the last seat makes the ride `full` and, in the same
 *   transaction, declines every other waiting request (`declinedBecauseFull`).
 * - Ride DMs (`canReply`, read by chat through its `RideSubjects` port): writable only while the
 *   DM's owner is still the host, and the ride is `open` or the rider accepted. A DM with a former
 *   host is read-only for both sides.
 * - "Upcoming" = open, full or closed, and departing less than `RIDE_LIST_GRACE_MS` ago.
 * - Privacy: rides, ride DMs and group chats show first names only, never an enrollment number or
 *   an author id. People are author ids (`viewer.authorId`), never account ids. A rider's seat
 *   request id (`members[].requestId`) is shown to the host only.
 * - The bell (through `NotificationSender`, after the change commits, never failing it): a new
 *   seat request rings the host; accepting, declining (auto-declines too) or removing rings the
 *   rider. Each links to the rider's DM with the host who decided and names the ride (destination
 *   and time), never a person. Group chat messages ring every other member (one item per chat), and
 *   a host hand-over tells the members.
 * - Staff and faculty: unlike Buy & Sell, nothing in Rides shows an enrollment number, so staff
 *   (who have none) may offer and ask for seats like students. No `viewer.enrollment` check.
 */
export interface RidesService extends RideGroupChat {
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
  /**
   * The host removes an accepted rider: `accepted → removed` (final), freeing the seat. Owner only
   * (404 for anyone else); 409 unless `accepted`, or once the ride has departed or was
   * cancelled/completed.
   */
  remove(viewer: Viewer, requestId: string): Promise<void>;
  /** The rider only (404 otherwise); must be `requested` (409). */
  withdraw(viewer: Viewer, requestId: string): Promise<void>;
  /**
   * "Leave this ride". A rider: my `accepted` seat request → `left`, freeing the seat (a `full` ride
   * goes back to `open`); 409 unless I'm accepted, or once the ride has departed or is
   * closed/cancelled/completed. The host: hands the ride to the rider accepted first, or cancels
   * it when nobody else is in it (see above); 409 once departed or cancelled/completed. 404 unknown ride.
   */
  leave(viewer: Viewer, rideId: string): Promise<void>;
  /** Upcoming rides I own or was accepted into, soonest first. */
  mine(viewer: Viewer): Promise<Ride[]>;

  // For the chat module (its `RideSubjects` port).
  getSummary(rideId: string): Promise<RideSummary | null>;
  /** The rider's seat request on the ride, if they ever asked. */
  getRequestOf(rideId: string, riderAuthorId: string): Promise<JoinRequest | null>;
  /**
   * Whether the DM between `ownerAuthorId` (the host when it opened) and this rider can still be
   * written in: they are still the host, and the ride is `open` or the rider accepted.
   */
  canReply(rideId: string, riderAuthorId: string, ownerAuthorId: string): Promise<boolean>;

  // Chat clean-up (decision 45): chats erase themselves 24 h after the ride leaves or is cancelled.
  /** Of `rideIds`, those whose chats are due to be erased at `at` (for chat's DMs). */
  chatsDueAmong(rideIds: readonly string[], at: Date): Promise<string[]>;
  /** Rides whose group chat is due to be erased at `at`. */
  groupChatsDue(at: Date): Promise<string[]>;
  /** Erases those rides' group chats (lines and read cursors); the rides stay. */
  eraseGroupChats(rideIds: readonly string[]): Promise<void>;

  /** What a shared link may show (decision 43): an open ride that hasn't left, or null when it's no longer available. Never a person. */
  linkPreview(rideId: string): Promise<LinkPreview | null>;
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

/**
 * My side of a request as the Ride card shows it: withdrawn, left or promoted (I was the host and
 * left) reads as never asked; removed stays removed (I can't ask again).
 */
function myRequestOf(r: SeatRequestRecord | undefined): MyJoinRequest {
  switch (r?.status) {
    case 'requested':
    case 'accepted':
    case 'declined':
    case 'removed':
      return r.status;
    default:
      return 'none';
  }
}

/** `declinedBecauseHostLeft` only when true (like the other optional rides-only flags in shared). */
function toJoinRequest(r: SeatRequestRecord): JoinRequest {
  const request: JoinRequest = { id: r.id, status: r.status, declinedBecauseFull: r.declinedBecauseFull };
  if (r.declinedBecauseHostLeft) request.declinedBecauseHostLeft = true;
  return request;
}

function parseTime(value: string, field: string): Date {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw new AppError('invalid', `${field}: not a valid time`);
  return at;
}

const notOpenMessage = (status: RideStatus) =>
  status === 'full' ? 'This ride is full' : "This ride isn't taking riders";

const rideSubject = (r: RideRecord): RideSubject => ({ kind: 'ride', destination: r.destination, departAt: r.departAt });

/** Before a host acts on the seats (remove, leave): the ride must be live and not have left. */
function assertBeforeDeparture(r: RideRecord, at: Date): void {
  if (r.status !== 'open' && r.status !== 'full' && r.status !== 'closed') {
    throw new AppError('conflict', "This ride isn't running any more");
  }
  if (r.departAt <= at) throw new AppError('conflict', 'This ride has already left');
}

export function createRidesService({ repo, accounts, dms, stats, notifications, now }: RidesServiceDeps): RidesService {
  const listSince = () => new Date(now().getTime() - RIDE_LIST_GRACE_MS);
  const subjectOf = (rideId: string) => ({ kind: 'ride', id: rideId }) as const;
  const groupChat = createRideGroupChat({ repo, accounts, notifications, now });

  async function toRides(viewer: Viewer, rows: RideRecord[]): Promise<Ride[]> {
    const ids = rows.map((r) => r.id);
    const others = rows.filter((r) => r.ownerAuthorId !== viewer.authorId);
    const [accepted, myRequests, myDms] = await Promise.all([
      repo.listAccepted(ids),
      repo.listRequestsByRider(viewer.authorId, others.map((r) => r.id)),
      dms.startedBy(viewer.authorId, 'ride'),
    ]);
    const profiles = await accounts.getPublicProfiles([
      ...rows.map((r) => r.ownerAuthorId),
      ...accepted.map((q) => q.riderAuthorId),
    ]);
    const ridersByRide = acceptedByRide(accepted);
    const requestByRide = new Map(myRequests.map((q) => [q.rideId, q]));
    /** `${rideId}:${ownerAuthorId}` → my DM with that host about that ride. */
    const dmWith = new Map(myDms.map((d) => [`${d.subjectId}:${d.ownerAuthorId}`, d.conversationId]));

    return rows.flatMap((r) => {
      const members = rideMembers(viewer.authorId, r.ownerAuthorId, ridersByRide.get(r.id) ?? [], profiles);
      if (!members) return []; // owner unknown: don't show the ride
      const isMine = r.ownerAuthorId === viewer.authorId;
      const myRequest = isMine ? 'none' : myRequestOf(requestByRide.get(r.id));
      const ride: Ride = {
        id: r.id,
        direction: r.direction,
        destination: r.destination,
        departAt: r.departAt.toISOString(),
        seatsTotal: r.seatsTotal,
        members,
        status: r.status,
        isMine,
        myRequest,
        // My DM with the current host only: one with a former host is read-only history.
        conversationId: isMine ? null : (dmWith.get(`${r.id}:${r.ownerAuthorId}`) ?? null),
        inGroupChat: r.status !== 'cancelled' && (isMine || myRequest === 'accepted'),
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

  const notFoundRequest = () => new AppError('not_found', 'Request not found');

  /** A request on a ride the viewer owns. Anyone else gets 404 (existence not revealed). */
  async function ownersRequest(viewer: Viewer, requestId: string): Promise<{ request: SeatRequestRecord; ride: RideRecord }> {
    const request = await repo.findRequest(requestId);
    const ride = request ? await repo.findRide(request.rideId) : null;
    if (!request || !ride || ride.ownerAuthorId !== viewer.authorId) throw notFoundRequest();
    return { request, ride };
  }

  /** `asked`: a new seat request, so the DM comes back for a host who had deleted it. */
  const openDm = (viewer: Viewer, ride: RideRecord, asked = false) =>
    dms.openFor({ subject: subjectOf(ride.id), starterAuthorId: viewer.authorId, ownerAuthorId: ride.ownerAuthorId, awaitsOwner: asked });

  const changed = () => new AppError('conflict', 'This request changed meanwhile; refresh and try again');

  /**
   * Rings the rider's bell about the host's decision, linking to their DM with that host
   * (`hostAuthorId`: the host who decided, who may have just left).
   */
  const tellRider = (
    kind: 'ride_accepted' | 'ride_declined' | 'ride_removed',
    ride: RideRecord,
    hostAuthorId: string,
    riderAuthorId: string,
  ) =>
    notifications.conversationEvent({
      kind,
      recipientAuthorId: riderAuthorId,
      actorAuthorId: hostAuthorId,
      about: async () => {
        const conversationId = await dms.findFor({
          subject: subjectOf(ride.id),
          starterAuthorId: riderAuthorId,
          ownerAuthorId: hostAuthorId,
        });
        return conversationId ? { conversationId, subject: rideSubject(ride) } : null;
      },
    });

  /** A seat was freed under the lock: a `full` ride takes riders again (`closed` stays closed). */
  async function reopenIfFull(locked: RideRecord, tx: LockedRideTx): Promise<void> {
    if (locked.status !== 'full') return;
    if (!(await tx.updateRideStatus('full', transitionRide('full', 'open')))) throw changed();
  }

  /** A chat event line about `authorId`, in the same transaction as the change it records. */
  const event = (tx: LockedRideTx, kind: 'joined' | 'left' | 'removed' | 'host', authorId: string, sentAt: Date) =>
    tx.insertChatMessage({ authorId, kind, text: null, sentAt });

  /** An accepted rider gives their seat back. */
  async function riderLeaves(viewer: Viewer, ride: RideRecord): Promise<void> {
    const request = await repo.findRequestFor(ride.id, viewer.authorId);
    if (request?.status !== 'accepted') throw new AppError('conflict', "You don't have a seat in this ride");
    // Re-checked under the lock: the ride (or my request) may change meanwhile.
    const left = await repo.withLockedRide(ride.id, async (locked, tx) => {
      const at = now();
      if (locked.status !== 'open' && locked.status !== 'full') {
        throw new AppError('conflict', "This ride isn't taking riders any more");
      }
      if (locked.departAt <= at) throw new AppError('conflict', 'This ride has already left');
      const next = transitionSeatRequest(request.status, 'left');
      if (!(await tx.updateRequestStatus(request.id, 'accepted', next, at))) throw changed();
      await reopenIfFull(locked, tx);
      await event(tx, 'left', viewer.authorId, at);
      return true;
    });
    if (left) await notifications.leftGroupChat(viewer.authorId, { kind: 'ride', rideId: ride.id });
  }

  /**
   * The host leaves: the rider accepted first becomes the host, or the ride is cancelled when
   * nobody else is in it. Every waiting request is declined (`declinedBecauseHostLeft`).
   */
  async function hostLeaves(viewer: Viewer, ride: RideRecord): Promise<void> {
    const outcome = await repo.withLockedRide(ride.id, async (locked, tx) => {
      if (locked.ownerAuthorId !== viewer.authorId) throw changed(); // handed over meanwhile
      const at = now();
      assertBeforeDeparture(locked, at);
      const waiting = await tx.declineWaitingBecauseHostLeft(at);
      const accepted = await tx.listAccepted();
      const [next] = accepted;
      if (!next) {
        const cancelled = transitionRide(locked.status, 'cancelled');
        if (!(await tx.updateRideStatus(locked.status, cancelled, at))) throw changed();
        return { waiting, handOver: null };
      }
      const promoted = transitionSeatRequest(next.status, 'promoted');
      if (!(await tx.updateRequestStatus(next.id, 'accepted', promoted, at))) throw changed();
      if (!(await tx.setOwner(viewer.authorId, next.riderAuthorId))) throw changed();
      await reopenIfFull(locked, tx); // the new host's seat was a rider's: one fewer taken
      await event(tx, 'left', viewer.authorId, at);
      // 1 ms later, so "left" always reads before "host" (lines are ordered by time).
      await event(tx, 'host', next.riderAuthorId, new Date(at.getTime() + 1));
      // The members now: the new host and the other accepted riders.
      return { waiting, handOver: { newHost: next.riderAuthorId, members: accepted.map((q) => q.riderAuthorId) } };
    });
    if (!outcome) return;
    // The host who left is out of the group chat: their bell items about it go.
    await notifications.leftGroupChat(viewer.authorId, { kind: 'ride', rideId: ride.id });
    // After the commit: each waiting rider hears from their DM with the host who left, and the
    // members hear there's a new host (the new host in their own words).
    for (const riderAuthorId of outcome.waiting) await tellRider('ride_declined', ride, viewer.authorId, riderAuthorId);
    if (outcome.handOver) {
      await notifications.newHost({
        group: { kind: 'ride', rideId: ride.id, subject: rideSubject(ride) },
        memberAuthorIds: outcome.handOver.members,
        newHostAuthorId: outcome.handOver.newHost,
        formerHostAuthorId: viewer.authorId,
      });
    }
  }

  return {
    ...groupChat,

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
      if (existing?.status === 'removed') throw new AppError('forbidden', 'The host removed you from this ride');
      // Idempotent: asking again while requested / accepted just reopens the DM (always with the
      // current host: a host change declines every waiting request).
      if (existing && (existing.status === 'requested' || existing.status === 'accepted')) return openDm(viewer, ride);

      // No new DM unless the ride is open.
      if (!isUpcoming(ride, now())) throw new AppError('conflict', 'This ride has already left or was cancelled');
      if (ride.status !== 'open') throw new AppError('conflict', notOpenMessage(ride.status));

      const asked = existing
        ? await repo.updateRequestStatus(existing.id, existing.status, transitionSeatRequest(existing.status, 'requested'), null)
        : await repo.insertRequest({ rideId, riderAuthorId: viewer.authorId, createdAt: now() });
      if (!asked) {
        // Lost a race with a parallel "Ask for a seat" from the same rider: theirs asked (and rings the bell).
        const raced = await repo.findRequestFor(rideId, viewer.authorId);
        if (raced?.status !== 'requested') throw changed();
        return openDm(viewer, ride);
      }
      const dm = await openDm(viewer, ride, true);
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
        await tellRider('ride_declined', ride, viewer.authorId, request.riderAuthorId);
        return;
      }
      transitionSeatRequest(request.status, 'accepted'); // 409 unless requested
      // Accept takes one seat; the last one makes the ride full and declines everyone still
      // waiting. One transaction with the ride locked, so concurrent accepts can't overfill it.
      // Returns the riders declined because the ride filled up (null if it didn't fill).
      const outcome = await repo.withLockedRide(ride.id, async (locked, tx) => {
        if (locked.ownerAuthorId !== viewer.authorId) throw notFoundRequest(); // not the host any more
        if (locked.status !== 'open') throw new AppError('conflict', notOpenMessage(locked.status));
        const at = now();
        if (!(await tx.updateRequestStatus(request.id, 'requested', 'accepted', at))) throw changed();
        await event(tx, 'joined', request.riderAuthorId, at);
        if (seatsTaken(locked) + 1 < locked.seatsTotal) return { autoDeclined: null };
        const next = transitionRide(locked.status, 'full');
        if (!(await tx.updateRideStatus(locked.status, next))) throw changed();
        return { autoDeclined: await tx.declineWaiting(at) };
      });
      if (outcome === null) return; // the ride is gone
      // After the commit: a seat taken, and maybe the ride filled up.
      await stats.count('ride.seat_filled');
      if (outcome.autoDeclined) await stats.count('ride.full');
      await tellRider('ride_accepted', ride, viewer.authorId, request.riderAuthorId);
      for (const riderAuthorId of outcome.autoDeclined ?? []) {
        await tellRider('ride_declined', ride, viewer.authorId, riderAuthorId);
      }
    },

    async remove(viewer, requestId) {
      const { request, ride } = await ownersRequest(viewer, requestId);
      transitionSeatRequest(request.status, 'removed'); // 409 unless accepted
      const removed = await repo.withLockedRide(ride.id, async (locked, tx) => {
        if (locked.ownerAuthorId !== viewer.authorId) throw notFoundRequest(); // not the host any more
        const at = now();
        assertBeforeDeparture(locked, at);
        if (!(await tx.updateRequestStatus(request.id, 'accepted', 'removed', at))) throw changed();
        await reopenIfFull(locked, tx);
        await event(tx, 'removed', request.riderAuthorId, at);
        return true;
      });
      if (!removed) return;
      await notifications.leftGroupChat(request.riderAuthorId, { kind: 'ride', rideId: ride.id });
      await tellRider('ride_removed', ride, viewer.authorId, request.riderAuthorId);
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
      if (ride.ownerAuthorId === viewer.authorId) return hostLeaves(viewer, ride);
      return riderLeaves(viewer, ride);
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

    async chatsDueAmong(rideIds, at) {
      return repo.endedAmong(rideIds, new Date(at.getTime() - CHAT_KEEP_AFTER_PLAN_MS));
    },

    async groupChatsDue(at) {
      return repo.endedWithChat(new Date(at.getTime() - CHAT_KEEP_AFTER_PLAN_MS));
    },

    async eraseGroupChats(rideIds) {
      await repo.eraseChats(rideIds);
    },

    async linkPreview(rideId) {
      const r = await repo.findRide(rideId);
      // Gone once it has left, was cancelled or closed; a full one still previews, saying full.
      if (!r || (r.status !== 'open' && r.status !== 'full') || r.departAt <= now()) return null;
      const left = Math.max(0, r.seatsTotal - seatsTaken(r));
      const title = r.direction === 'returning' ? `Cab from ${r.destination} to campus` : `Cab to ${r.destination}`;
      const seats = r.status === 'full' || left === 0 ? 'full' : `${left} ${left === 1 ? 'seat' : 'seats'} left`;
      const when = campusWhen(r.departAt);
      return {
        title,
        // Never the meeting point: this page is public (docs/PRODUCT.md → Privacy).
        description: `${when} · ${seats}`,
        imageUrl: null,
        card: { chip: 'Ride', text: `${title} · ${when} · ${seats}`, colours: { fill: '#B5D4F4', text: '#0C447C' } },
      };
    },

    async canReply(rideId, riderAuthorId, ownerAuthorId) {
      const [ride, request] = await Promise.all([repo.findRide(rideId), repo.findRequestFor(rideId, riderAuthorId)]);
      if (!ride || ride.ownerAuthorId !== ownerAuthorId) return false; // a DM with a former host
      return ride.status === 'open' || request?.status === 'accepted';
    },
  };
}
