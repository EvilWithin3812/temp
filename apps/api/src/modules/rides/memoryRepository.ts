import { randomUUID } from 'node:crypto';
import type { LockedRideTx, RidesRepository } from './repository';
import type { RideRecord, SeatRequestRecord } from './types';

type StoredRide = Omit<RideRecord, 'acceptedCount'>;

export function createMemoryRidesRepository(): RidesRepository {
  let rides = new Map<string, StoredRide>();
  let requests = new Map<string, SeatRequestRecord>();
  /** Per-ride lock: a promise chain, so `withLockedRide` calls for one ride run sequentially. */
  const locks = new Map<string, Promise<unknown>>();

  const acceptedCount = (rideId: string) =>
    [...requests.values()].filter((r) => r.rideId === rideId && r.status === 'accepted').length;
  const withCount = (r: StoredRide): RideRecord => ({ ...r, acceptedCount: acceptedCount(r.id) });
  const copyR = (r: SeatRequestRecord): SeatRequestRecord => ({ ...r });
  const soonestFirst = (a: StoredRide, b: StoredRide) => a.departAt.getTime() - b.departAt.getTime();
  const isUpcoming = (r: StoredRide, since: Date) =>
    (r.status === 'open' || r.status === 'full' || r.status === 'closed') && r.departAt > since;

  const updateRequestStatus: RidesRepository['updateRequestStatus'] = async (id, from, to, decidedAt) => {
    const r = requests.get(id);
    if (!r || r.status !== from) return null;
    r.status = to;
    r.decidedAt = decidedAt;
    r.declinedBecauseFull = false;
    return copyR(r);
  };

  return {
    async insertRide(n) {
      const r: StoredRide = { ...n, id: randomUUID() };
      rides.set(r.id, r);
      return withCount(r);
    },
    async findRide(id) {
      const r = rides.get(id);
      return r ? withCount(r) : null;
    },
    async listUpcoming(since) {
      return [...rides.values()].filter((r) => isUpcoming(r, since)).sort(soonestFirst).map(withCount);
    },
    async listUpcomingFor(authorId, since) {
      const acceptedIn = new Set(
        [...requests.values()].filter((r) => r.riderAuthorId === authorId && r.status === 'accepted').map((r) => r.rideId),
      );
      return [...rides.values()]
        .filter((r) => isUpcoming(r, since) && (r.ownerAuthorId === authorId || acceptedIn.has(r.id)))
        .sort(soonestFirst)
        .map(withCount);
    },
    async listByOwner(ownerAuthorId) {
      return [...rides.values()].filter((r) => r.ownerAuthorId === ownerAuthorId).sort(soonestFirst).map(withCount);
    },

    async findRequest(id) {
      const r = requests.get(id);
      return r ? copyR(r) : null;
    },
    async findRequestFor(rideId, riderAuthorId) {
      for (const r of requests.values()) {
        if (r.rideId === rideId && r.riderAuthorId === riderAuthorId) return copyR(r);
      }
      return null;
    },
    async listRequestsByRider(riderAuthorId, rideIds) {
      const ids = new Set(rideIds);
      return [...requests.values()].filter((r) => r.riderAuthorId === riderAuthorId && ids.has(r.rideId)).map(copyR);
    },
    async listAccepted(rideIds) {
      const ids = new Set(rideIds);
      return [...requests.values()]
        .filter((r) => ids.has(r.rideId) && r.status === 'accepted')
        .sort((a, b) => (a.decidedAt?.getTime() ?? 0) - (b.decidedAt?.getTime() ?? 0))
        .map(copyR);
    },
    async insertRequest(n) {
      for (const r of requests.values()) {
        if (r.rideId === n.rideId && r.riderAuthorId === n.riderAuthorId) return null;
      }
      const r: SeatRequestRecord = { ...n, id: randomUUID(), status: 'requested', declinedBecauseFull: false, decidedAt: null };
      requests.set(r.id, r);
      return copyR(r);
    },
    updateRequestStatus,

    async withLockedRide(rideId, work) {
      const previous = locks.get(rideId) ?? Promise.resolve();
      const run = previous.then(async () => {
        if (!rides.has(rideId)) return null;
        // Snapshot for rollback if `work` throws (the memory stand-in for a transaction).
        const savedRides = new Map([...rides].map(([k, v]) => [k, { ...v }]));
        const savedRequests = new Map([...requests].map(([k, v]) => [k, { ...v }]));
        const ride = () => {
          const r = rides.get(rideId);
          if (!r) throw new Error('Locked ride vanished');
          return r;
        };
        const tx: LockedRideTx = {
          updateRequestStatus,
          async updateRideStatus(from, to) {
            const r = ride();
            if (r.status !== from) return false;
            r.status = to;
            return true;
          },
          async declineWaiting(decidedAt) {
            const declined: string[] = [];
            for (const r of requests.values()) {
              if (r.rideId !== rideId || r.status !== 'requested') continue;
              r.status = 'declined';
              r.declinedBecauseFull = true;
              r.decidedAt = decidedAt;
              declined.push(r.riderAuthorId);
            }
            return declined;
          },
        };
        try {
          return await work(withCount(ride()), tx);
        } catch (err) {
          rides = savedRides;
          requests = savedRequests;
          throw err;
        }
      });
      locks.set(rideId, run.catch(() => undefined));
      return run;
    },
  };
}
