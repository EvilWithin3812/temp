import { randomUUID } from 'node:crypto';
import type { LockedMatchTx, SportsRepository } from './repository';
import type { MatchRecord, RequestRecord } from './types';

type StoredMatch = Omit<MatchRecord, 'acceptedCount'>;

export function createMemorySportsRepository(): SportsRepository {
  let matches = new Map<string, StoredMatch>();
  let requests = new Map<string, RequestRecord>();
  /** Per-match lock: a promise chain, so `withLockedMatch` calls for one match run sequentially. */
  const locks = new Map<string, Promise<unknown>>();

  const acceptedCount = (matchId: string) =>
    [...requests.values()].filter((r) => r.matchId === matchId && r.status === 'accepted').length;
  const withCount = (m: StoredMatch): MatchRecord => ({ ...m, acceptedCount: acceptedCount(m.id) });
  const copyR = (r: RequestRecord): RequestRecord => ({ ...r });
  const soonestFirst = (a: StoredMatch, b: StoredMatch) => a.startsAt.getTime() - b.startsAt.getTime();
  const isUpcoming = (m: StoredMatch, since: Date) =>
    (m.status === 'recruiting' || m.status === 'full') && m.startsAt > since;

  const updateRequestStatus: SportsRepository['updateRequestStatus'] = async (id, from, to, decidedAt) => {
    const r = requests.get(id);
    if (!r || r.status !== from) return null;
    r.status = to;
    r.decidedAt = decidedAt;
    return copyR(r);
  };

  return {
    async insertMatch(n) {
      const m: StoredMatch = { ...n, id: randomUUID(), status: 'recruiting' };
      matches.set(m.id, m);
      return withCount(m);
    },
    async findMatch(id) {
      const m = matches.get(id);
      return m ? withCount(m) : null;
    },
    async listUpcoming(since) {
      return [...matches.values()].filter((m) => isUpcoming(m, since)).sort(soonestFirst).map(withCount);
    },
    async listUpcomingFor(accountId, since) {
      const acceptedIn = new Set(
        [...requests.values()].filter((r) => r.playerAccountId === accountId && r.status === 'accepted').map((r) => r.matchId),
      );
      return [...matches.values()]
        .filter((m) => isUpcoming(m, since) && (m.organizerAccountId === accountId || acceptedIn.has(m.id)))
        .sort(soonestFirst)
        .map(withCount);
    },
    async listByOrganizer(organizerAccountId) {
      return [...matches.values()].filter((m) => m.organizerAccountId === organizerAccountId).sort(soonestFirst).map(withCount);
    },

    async findRequest(id) {
      const r = requests.get(id);
      return r ? copyR(r) : null;
    },
    async findRequestFor(matchId, playerAccountId) {
      for (const r of requests.values()) {
        if (r.matchId === matchId && r.playerAccountId === playerAccountId) return copyR(r);
      }
      return null;
    },
    async listRequestsByPlayer(playerAccountId, matchIds) {
      const ids = new Set(matchIds);
      return [...requests.values()].filter((r) => r.playerAccountId === playerAccountId && ids.has(r.matchId)).map(copyR);
    },
    async insertRequest(n) {
      for (const r of requests.values()) {
        if (r.matchId === n.matchId && r.playerAccountId === n.playerAccountId) return null;
      }
      const r: RequestRecord = { ...n, id: randomUUID(), status: 'requested', decidedAt: null };
      requests.set(r.id, r);
      return copyR(r);
    },
    updateRequestStatus,

    async withLockedMatch(matchId, work) {
      const previous = locks.get(matchId) ?? Promise.resolve();
      const run = previous.then(async () => {
        const m = matches.get(matchId);
        if (!m) return null;
        // Snapshot for rollback if `work` throws (the memory stand-in for a transaction).
        const savedMatches = new Map([...matches].map(([k, v]) => [k, { ...v }]));
        const savedRequests = new Map([...requests].map(([k, v]) => [k, { ...v }]));
        const tx: LockedMatchTx = {
          updateRequestStatus,
          async updateMatchStatus(from, to) {
            if (m.status !== from) return false;
            m.status = to;
            return true;
          },
        };
        try {
          return await work(withCount(m), tx);
        } catch (err) {
          matches = savedMatches;
          requests = savedRequests;
          throw err;
        }
      });
      locks.set(matchId, run.catch(() => undefined));
      return run;
    },
  };
}
