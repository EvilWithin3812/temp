import { randomUUID } from 'node:crypto';
import type { LockedRideTx, RidesRepository } from './repository';
import type { RideChatMessageRecord, RideRecord, SeatRequestRecord } from './types';

type StoredRide = Omit<RideRecord, 'acceptedCount'> & { cancelledAt?: Date };

export function createMemoryRidesRepository(): RidesRepository {
  let rides = new Map<string, StoredRide>();
  let requests = new Map<string, SeatRequestRecord>();
  /** Group chat lines, insertion order = send order. Append-only. */
  let chat: RideChatMessageRecord[] = [];
  const reads = new Map<string, Date>(); // `${rideId}:${authorId}` → last read
  /** Per-ride lock: a promise chain, so `withLockedRide` calls for one ride run sequentially. */
  const locks = new Map<string, Promise<unknown>>();

  const acceptedCount = (rideId: string) =>
    [...requests.values()].filter((r) => r.rideId === rideId && r.status === 'accepted').length;
  const withCount = ({ cancelledAt: _cancelledAt, ...r }: StoredRide): RideRecord => ({ ...r, acceptedCount: acceptedCount(r.id) });
  const copyR = (r: SeatRequestRecord): SeatRequestRecord => ({ ...r });
  /** Over before `cutoff`: departed, or cancelled before it (same rule as the Postgres repo). */
  const ended = (r: StoredRide, cutoff: Date) =>
    r.departAt < cutoff || (r.status === 'cancelled' && (r.cancelledAt ?? r.departAt) < cutoff);
  const copyM = (m: RideChatMessageRecord): RideChatMessageRecord => ({ ...m });
  const soonestFirst = (a: StoredRide, b: StoredRide) => a.departAt.getTime() - b.departAt.getTime();
  const isUpcoming = (r: StoredRide, since: Date) =>
    (r.status === 'open' || r.status === 'full' || r.status === 'closed') && r.departAt > since;
  const acceptedIn = (rideIds: ReadonlySet<string>) =>
    [...requests.values()]
      .filter((r) => rideIds.has(r.rideId) && r.status === 'accepted')
      .sort((a, b) => (a.decidedAt?.getTime() ?? 0) - (b.decidedAt?.getTime() ?? 0));
  const ridesAcceptedFor = (authorId: string) =>
    new Set([...requests.values()].filter((r) => r.riderAuthorId === authorId && r.status === 'accepted').map((r) => r.rideId));

  const updateRequestStatus: RidesRepository['updateRequestStatus'] = async (id, from, to, decidedAt) => {
    const r = requests.get(id);
    if (!r || r.status !== from) return null;
    r.status = to;
    r.decidedAt = decidedAt;
    r.declinedBecauseFull = false;
    r.declinedBecauseHostLeft = false;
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
      const accepted = ridesAcceptedFor(authorId);
      return [...rides.values()]
        .filter((r) => isUpcoming(r, since) && (r.ownerAuthorId === authorId || accepted.has(r.id)))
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
      return acceptedIn(new Set(rideIds)).map(copyR);
    },
    async insertRequest(n) {
      for (const r of requests.values()) {
        if (r.rideId === n.rideId && r.riderAuthorId === n.riderAuthorId) return null;
      }
      const r: SeatRequestRecord = {
        ...n,
        id: randomUUID(),
        status: 'requested',
        declinedBecauseFull: false,
        declinedBecauseHostLeft: false,
        decidedAt: null,
      };
      requests.set(r.id, r);
      return copyR(r);
    },
    updateRequestStatus,

    async listChatRidesFor(authorId, since) {
      const accepted = ridesAcceptedFor(authorId);
      return [...rides.values()]
        .filter((r) => r.status !== 'cancelled' && r.departAt > since && (r.ownerAuthorId === authorId || accepted.has(r.id)))
        .map(withCount);
    },
    async endedAmong(ids, cutoff) {
      return ids.filter((id) => {
        const r = rides.get(id);
        return r !== undefined && ended(r, cutoff);
      });
    },
    async endedWithChat(cutoff) {
      return [...rides.values()].filter((r) => ended(r, cutoff) && chat.some((m) => m.rideId === r.id)).map((r) => r.id);
    },
    async eraseChats(ids) {
      const gone = new Set(ids);
      chat = chat.filter((m) => !gone.has(m.rideId));
      for (const key of [...reads.keys()]) if (gone.has(key.split(':')[0]!)) reads.delete(key);
    },
    async listChatMessages(rideId) {
      return chat.filter((m) => m.rideId === rideId).map(copyM);
    },
    async chatOverviews(rideIds, authorId) {
      const overviews = new Map<string, { lastMessage: RideChatMessageRecord | null; unread: number }>();
      for (const rideId of rideIds) {
        const lines = chat.filter((m) => m.rideId === rideId);
        const cursor = reads.get(`${rideId}:${authorId}`);
        const last = lines[lines.length - 1];
        overviews.set(rideId, {
          lastMessage: last ? copyM(last) : null,
          unread: lines.filter((m) => m.authorId !== authorId && (!cursor || m.sentAt > cursor)).length,
        });
      }
      return overviews;
    },
    async advanceChatRead(rideId, authorId, at) {
      const key = `${rideId}:${authorId}`;
      const current = reads.get(key);
      if (!current || at > current) reads.set(key, at);
    },

    async withLockedRide(rideId, work) {
      const previous = locks.get(rideId) ?? Promise.resolve();
      const run = previous.then(async () => {
        if (!rides.has(rideId)) return null;
        // Snapshot for rollback if `work` throws (the memory stand-in for a transaction).
        const savedRides = new Map([...rides].map(([k, v]) => [k, { ...v }]));
        const savedRequests = new Map([...requests].map(([k, v]) => [k, { ...v }]));
        const savedChat = [...chat];
        const ride = () => {
          const r = rides.get(rideId);
          if (!r) throw new Error('Locked ride vanished');
          return r;
        };
        const declineWaiting = (decidedAt: Date, because: 'full' | 'hostLeft') => {
          const declined: string[] = [];
          for (const r of requests.values()) {
            if (r.rideId !== rideId || r.status !== 'requested') continue;
            r.status = 'declined';
            r.declinedBecauseFull = because === 'full';
            r.declinedBecauseHostLeft = because === 'hostLeft';
            r.decidedAt = decidedAt;
            declined.push(r.riderAuthorId);
          }
          return declined;
        };
        const tx: LockedRideTx = {
          updateRequestStatus,
          async updateRideStatus(from, to, at) {
            const r = ride();
            if (r.status !== from) return false;
            r.status = to;
            if (to === 'cancelled' && at) r.cancelledAt = at;
            return true;
          },
          async setOwner(from, to) {
            const r = ride();
            if (r.ownerAuthorId !== from) return false;
            r.ownerAuthorId = to;
            return true;
          },
          async listAccepted() {
            return acceptedIn(new Set([rideId])).map(copyR);
          },
          async declineWaiting(decidedAt) {
            return declineWaiting(decidedAt, 'full');
          },
          async declineWaitingBecauseHostLeft(decidedAt) {
            return declineWaiting(decidedAt, 'hostLeft');
          },
          async insertChatMessage(n) {
            const m: RideChatMessageRecord = { ...n, rideId, id: randomUUID() };
            chat.push(m);
            return copyM(m);
          },
        };
        try {
          return await work(withCount(ride()), tx);
        } catch (err) {
          rides = savedRides;
          requests = savedRequests;
          chat = savedChat;
          throw err;
        }
      });
      locks.set(rideId, run.catch(() => undefined));
      return run;
    },
  };
}
