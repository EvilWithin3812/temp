import { randomUUID } from 'node:crypto';
import type { LockedMatchTx, SportsRepository } from './repository';
import type { MatchChatMessageRecord, MatchChatOverview, MatchRecord, RequestRecord } from './types';

type StoredMatch = Omit<MatchRecord, 'acceptedCount'> & { cancelledAt?: Date };

export function createMemorySportsRepository(): SportsRepository {
  let matches = new Map<string, StoredMatch>();
  let requests = new Map<string, RequestRecord>();
  /** Group chat lines, insertion order = send order. Append-only. */
  let chat: MatchChatMessageRecord[] = [];
  const reads = new Map<string, Date>(); // `${matchId}:${authorId}` → last read
  /** Per-match lock: a promise chain, so `withLockedMatch` calls for one match run sequentially. */
  const locks = new Map<string, Promise<unknown>>();

  const acceptedCount = (matchId: string) =>
    [...requests.values()].filter((r) => r.matchId === matchId && r.status === 'accepted').length;
  const withCount = ({ cancelledAt: _cancelledAt, ...m }: StoredMatch): MatchRecord => ({ ...m, acceptedCount: acceptedCount(m.id) });
  /** Over before `cutoff`: started, or cancelled before it (same rule as the Postgres repo). */
  const ended = (m: StoredMatch, cutoff: Date) =>
    m.startsAt < cutoff || (m.status === 'cancelled' && (m.cancelledAt ?? m.startsAt) < cutoff);
  const copyR = (r: RequestRecord): RequestRecord => ({ ...r });
  const copyC = (m: MatchChatMessageRecord): MatchChatMessageRecord => ({ ...m });
  const soonestFirst = (a: StoredMatch, b: StoredMatch) => a.startsAt.getTime() - b.startsAt.getTime();
  const isUpcoming = (m: StoredMatch, since: Date) =>
    (m.status === 'recruiting' || m.status === 'full') && m.startsAt > since;
  const acceptedIn = (matchIds: ReadonlySet<string>) =>
    [...requests.values()]
      .filter((r) => matchIds.has(r.matchId) && r.status === 'accepted')
      .sort((a, b) => (a.decidedAt?.getTime() ?? 0) - (b.decidedAt?.getTime() ?? 0));
  const matchesAcceptedFor = (authorId: string) =>
    new Set([...requests.values()].filter((r) => r.playerAuthorId === authorId && r.status === 'accepted').map((r) => r.matchId));

  const updateRequestStatus: SportsRepository['updateRequestStatus'] = async (id, from, to, decidedAt) => {
    const r = requests.get(id);
    if (!r || r.status !== from) return null;
    r.status = to;
    r.decidedAt = decidedAt;
    r.declinedBecauseHostLeft = false;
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
    async listUpcomingFor(authorId, since) {
      const accepted = matchesAcceptedFor(authorId);
      return [...matches.values()]
        .filter((m) => isUpcoming(m, since) && (m.organizerAuthorId === authorId || accepted.has(m.id)))
        .sort(soonestFirst)
        .map(withCount);
    },
    async listByOrganizer(organizerAuthorId) {
      return [...matches.values()].filter((m) => m.organizerAuthorId === organizerAuthorId).sort(soonestFirst).map(withCount);
    },

    async findRequest(id) {
      const r = requests.get(id);
      return r ? copyR(r) : null;
    },
    async findRequestFor(matchId, playerAuthorId) {
      for (const r of requests.values()) {
        if (r.matchId === matchId && r.playerAuthorId === playerAuthorId) return copyR(r);
      }
      return null;
    },
    async listRequestsByPlayer(playerAuthorId, matchIds) {
      const ids = new Set(matchIds);
      return [...requests.values()].filter((r) => r.playerAuthorId === playerAuthorId && ids.has(r.matchId)).map(copyR);
    },
    async listAccepted(matchIds) {
      return acceptedIn(new Set(matchIds)).map(copyR);
    },
    async insertRequest(n) {
      for (const r of requests.values()) {
        if (r.matchId === n.matchId && r.playerAuthorId === n.playerAuthorId) return null;
      }
      const r: RequestRecord = { ...n, id: randomUUID(), status: 'requested', declinedBecauseHostLeft: false, decidedAt: null };
      requests.set(r.id, r);
      return copyR(r);
    },
    updateRequestStatus,

    async listChatMatchesFor(authorId, since) {
      const accepted = matchesAcceptedFor(authorId);
      return [...matches.values()]
        .filter((m) => m.status !== 'cancelled' && m.startsAt > since && (m.organizerAuthorId === authorId || accepted.has(m.id)))
        .map(withCount);
    },
    async endedAmong(ids, cutoff) {
      return ids.filter((id) => {
        const m = matches.get(id);
        return m !== undefined && ended(m, cutoff);
      });
    },
    async endedWithChat(cutoff) {
      return [...matches.values()].filter((m) => ended(m, cutoff) && chat.some((c) => c.matchId === m.id)).map((m) => m.id);
    },
    async eraseChats(ids) {
      const gone = new Set(ids);
      chat = chat.filter((c) => !gone.has(c.matchId));
      for (const key of [...reads.keys()]) if (gone.has(key.split(':')[0]!)) reads.delete(key);
    },
    async listChatMessages(matchId) {
      return chat.filter((m) => m.matchId === matchId).map(copyC);
    },
    async chatOverviews(matchIds, authorId) {
      const overviews = new Map<string, MatchChatOverview>();
      for (const matchId of matchIds) {
        const lines = chat.filter((m) => m.matchId === matchId);
        const cursor = reads.get(`${matchId}:${authorId}`);
        const last = lines[lines.length - 1];
        overviews.set(matchId, {
          lastMessage: last ? copyC(last) : null,
          unread: lines.filter((m) => m.authorId !== authorId && (!cursor || m.sentAt > cursor)).length,
        });
      }
      return overviews;
    },
    async advanceChatRead(matchId, authorId, at) {
      const key = `${matchId}:${authorId}`;
      const current = reads.get(key);
      if (!current || at > current) reads.set(key, at);
    },

    async withLockedMatch(matchId, work) {
      const previous = locks.get(matchId) ?? Promise.resolve();
      const run = previous.then(async () => {
        if (!matches.has(matchId)) return null;
        // Snapshot for rollback if `work` throws (the memory stand-in for a transaction).
        const savedMatches = new Map([...matches].map(([k, v]) => [k, { ...v }]));
        const savedRequests = new Map([...requests].map(([k, v]) => [k, { ...v }]));
        const savedChat = [...chat];
        const match = () => {
          const m = matches.get(matchId);
          if (!m) throw new Error('Locked match vanished');
          return m;
        };
        const tx: LockedMatchTx = {
          updateRequestStatus,
          async updateMatchStatus(from, to, at) {
            const m = match();
            if (m.status !== from) return false;
            m.status = to;
            if (to === 'cancelled' && at) m.cancelledAt = at;
            return true;
          },
          async setOrganizer(from, to) {
            const m = match();
            if (m.organizerAuthorId !== from) return false;
            m.organizerAuthorId = to;
            return true;
          },
          async listAccepted() {
            return acceptedIn(new Set([matchId])).map(copyR);
          },
          async declineWaitingBecauseHostLeft(decidedAt) {
            const declined: string[] = [];
            for (const r of requests.values()) {
              if (r.matchId !== matchId || r.status !== 'requested') continue;
              r.status = 'declined';
              r.declinedBecauseHostLeft = true;
              r.decidedAt = decidedAt;
              declined.push(r.playerAuthorId);
            }
            return declined;
          },
          async insertChatMessage(n) {
            const m: MatchChatMessageRecord = { ...n, matchId, id: randomUUID() };
            chat.push(m);
            return copyC(m);
          },
        };
        try {
          return await work(withCount(match()), tx);
        } catch (err) {
          matches = savedMatches;
          requests = savedRequests;
          chat = savedChat;
          throw err;
        }
      });
      locks.set(matchId, run.catch(() => undefined));
      return run;
    },
  };
}
