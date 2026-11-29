import {
  compareMatches,
  MATCH_LIST_GRACE_MS,
  type CreateMatchInput,
  type JoinRequest,
  type Match,
  type MyJoinRequest,
} from '@circle/shared';
import type { Clock } from '../../clock';
import type { Viewer } from '../../auth/requireUser';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { DmDirectory } from '../chat';
import { transitionMatch } from './matchState';
import { transitionRequest } from './requestState';
import type { SportsRepository } from './repository';
import type { MatchRecord, MatchSummary, RequestRecord } from './types';

export type JoinDecision = 'accept' | 'decline';

/**
 * Sports (docs/TECH.md → Sports API, State machines → Match, Join request). Owned by the
 * sports module: only this service changes a match's or a request's status, and only through
 * `transitionMatch` / `transitionRequest`.
 *
 * - No group chat: "I'm in" files a join request and opens a DM with the organizer (via chat's
 *   `DmDirectory`). The organizer accepts (one spot filled; the last one makes the match `full`)
 *   or declines; the player can withdraw while `requested`, and ask again after declined/withdrawn.
 * - "Upcoming" = recruiting or full, and started less than `MATCH_LIST_GRACE_MS` ago.
 * - Privacy: matches show the organizer's display name only, never an enrollment number.
 */
export interface SportsService {
  /** Upcoming matches, recruiting first then full (`compareMatches`). */
  list(viewer: Viewer): Promise<Match[]>;
  /** Organizer = viewer. 400 if `startsAt` isn't a future time. */
  create(viewer: Viewer, input: CreateMatchInput): Promise<Match>;
  /** "I'm in": join request + DM. 404 unknown, 403 own, 409 not recruiting; idempotent while requested/accepted. */
  requestToJoin(viewer: Viewer, matchId: string): Promise<{ conversationId: string }>;
  /** DM without a request. 404 unknown, 403 own, 409 unless upcoming (or the DM already exists). */
  messageOrganizer(viewer: Viewer, matchId: string): Promise<{ conversationId: string }>;
  /** Organizer only (404 for anyone else); must be `requested` (409); accept needs `recruiting` (409). */
  decide(viewer: Viewer, requestId: string, decision: JoinDecision): Promise<void>;
  /** The player only (404 otherwise); must be `requested` (409). */
  withdraw(viewer: Viewer, requestId: string): Promise<void>;
  /** Upcoming matches I organize or was accepted into, soonest first. */
  mine(viewer: Viewer): Promise<Match[]>;

  // For the chat module (its `MatchSubjects` port).
  getSummary(matchId: string): Promise<MatchSummary | null>;
  /** The player's join request on the match, if they ever asked. */
  getRequestOf(matchId: string, playerAccountId: string): Promise<JoinRequest | null>;
}

export interface SportsServiceDeps {
  repo: SportsRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  dms: DmDirectory;
  now: Clock;
}

const playersIn = (m: MatchRecord) => m.playersAlreadyIn + m.acceptedCount;

/** My side of a request as the Match card shows it: withdrawn reads as never asked. */
function myRequestOf(r: RequestRecord | undefined): MyJoinRequest {
  if (!r || r.status === 'withdrawn') return 'none';
  return r.status;
}

export function createSportsService({ repo, accounts, dms, now }: SportsServiceDeps): SportsService {
  const listSince = () => new Date(now().getTime() - MATCH_LIST_GRACE_MS);
  const isUpcoming = (m: MatchRecord) =>
    (m.status === 'recruiting' || m.status === 'full') && m.startsAt > listSince();
  const subjectOf = (matchId: string) => ({ kind: 'match', id: matchId }) as const;

  async function toMatches(viewer: Viewer, rows: MatchRecord[]): Promise<Match[]> {
    const others = rows.filter((m) => m.organizerAccountId !== viewer.accountId);
    const [profiles, myRequests, myDms] = await Promise.all([
      accounts.getPublicProfiles(rows.map((m) => m.organizerAccountId)),
      repo.listRequestsByPlayer(viewer.accountId, others.map((m) => m.id)),
      dms.idsStartedBy(viewer.accountId, 'match'),
    ]);
    const requestByMatch = new Map(myRequests.map((r) => [r.matchId, r]));
    return rows.flatMap((m) => {
      const organizer = profiles.get(m.organizerAccountId);
      if (!organizer) return []; // organizer account gone: don't show the match
      const isMine = m.organizerAccountId === viewer.accountId;
      const match: Match = {
        id: m.id,
        sport: m.sport,
        startsAt: m.startsAt.toISOString(),
        playersTotal: m.playersTotal,
        playersIn: playersIn(m),
        status: m.status,
        organizer: { name: organizer.name }, // display name only (privacy)
        isMine,
        myRequest: isMine ? 'none' : myRequestOf(requestByMatch.get(m.id)),
        conversationId: isMine ? null : (myDms.get(m.id) ?? null),
      };
      if (m.venue !== null) match.venue = m.venue;
      if (m.level !== null) match.level = m.level;
      return [match];
    });
  }

  async function toMatch(viewer: Viewer, row: MatchRecord): Promise<Match> {
    const [match] = await toMatches(viewer, [row]);
    if (!match) throw new Error('Match organizer not found');
    return match;
  }

  /** The match someone other than its organizer wants to talk about. 404 unknown, 403 own. */
  async function othersMatch(viewer: Viewer, matchId: string, ownMessage: string): Promise<MatchRecord> {
    const match = await repo.findMatch(matchId);
    if (!match) throw new AppError('not_found', 'Match not found');
    if (match.organizerAccountId === viewer.accountId) throw new AppError('forbidden', ownMessage);
    return match;
  }

  const openDm = (viewer: Viewer, match: MatchRecord) =>
    dms.openFor({ subject: subjectOf(match.id), starterAccountId: viewer.accountId, ownerAccountId: match.organizerAccountId });

  /** A request the viewer organizes the match of. Anyone else gets 404 (existence not revealed). */
  async function organizersRequest(viewer: Viewer, requestId: string): Promise<{ request: RequestRecord; match: MatchRecord }> {
    const request = await repo.findRequest(requestId);
    const match = request ? await repo.findMatch(request.matchId) : null;
    if (!request || !match || match.organizerAccountId !== viewer.accountId) {
      throw new AppError('not_found', 'Request not found');
    }
    return { request, match };
  }

  const changed = () => new AppError('conflict', 'This request changed meanwhile; refresh and try again');

  return {
    async list(viewer) {
      const rows = await repo.listUpcoming(listSince());
      const matches = await toMatches(viewer, rows);
      return matches.sort(compareMatches);
    },

    async create(viewer, input) {
      const startsAt = new Date(input.startsAt);
      if (Number.isNaN(startsAt.getTime())) throw new AppError('invalid', 'startsAt: not a valid time');
      if (startsAt <= now()) throw new AppError('invalid', 'startsAt: the game must start in the future');
      const row = await repo.insertMatch({
        organizerAccountId: viewer.accountId,
        sport: input.sport,
        startsAt,
        playersTotal: input.playersTotal,
        playersAlreadyIn: input.playersAlreadyIn,
        venue: null,
        level: null,
        createdAt: now(),
      });
      return toMatch(viewer, row);
    },

    async requestToJoin(viewer, matchId) {
      const match = await othersMatch(viewer, matchId, "You can't join your own game");
      const existing = await repo.findRequestFor(matchId, viewer.accountId);
      // Idempotent: asking again while requested / accepted just reopens the DM.
      if (existing && (existing.status === 'requested' || existing.status === 'accepted')) return openDm(viewer, match);

      if (!isUpcoming(match)) throw new AppError('conflict', 'This game has already happened or was cancelled');
      if (match.status !== 'recruiting') throw new AppError('conflict', 'This game is full');

      if (existing) {
        const next = transitionRequest(existing.status, 'requested');
        if (!(await repo.updateRequestStatus(existing.id, existing.status, next, null))) throw changed();
      } else if (!(await repo.insertRequest({ matchId, playerAccountId: viewer.accountId, createdAt: now() }))) {
        // Lost a race with a parallel "I'm in" from the same player: theirs created it.
        const raced = await repo.findRequestFor(matchId, viewer.accountId);
        if (raced?.status !== 'requested') throw changed();
      }
      return openDm(viewer, match);
    },

    async messageOrganizer(viewer, matchId) {
      const match = await othersMatch(viewer, matchId, "You can't message yourself about your own game");
      const existing = await dms.findFor(subjectOf(matchId), viewer.accountId);
      if (existing) return { conversationId: existing };
      if (!isUpcoming(match)) throw new AppError('conflict', 'This game has already happened or was cancelled');
      return openDm(viewer, match);
    },

    async decide(viewer, requestId, decision) {
      const { request, match } = await organizersRequest(viewer, requestId);
      if (decision === 'decline') {
        const next = transitionRequest(request.status, 'declined');
        if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
        return;
      }
      transitionRequest(request.status, 'accepted'); // 409 unless requested
      // Accept fills one spot; the last one makes the match full. One transaction with the
      // match locked, so two concurrent accepts can't overfill it.
      await repo.withLockedMatch(match.id, async (locked, tx) => {
        if (locked.status !== 'recruiting') {
          throw new AppError('conflict', locked.status === 'full' ? 'This game is full' : 'This game is no longer recruiting');
        }
        if (!(await tx.updateRequestStatus(request.id, 'requested', 'accepted', now()))) throw changed();
        if (playersIn(locked) + 1 >= locked.playersTotal) {
          const next = transitionMatch(locked.status, 'full');
          if (!(await tx.updateMatchStatus(locked.status, next))) throw changed();
        }
      });
    },

    async withdraw(viewer, requestId) {
      const request = await repo.findRequest(requestId);
      if (!request || request.playerAccountId !== viewer.accountId) throw new AppError('not_found', 'Request not found');
      const next = transitionRequest(request.status, 'withdrawn');
      if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
    },

    async mine(viewer) {
      const rows = await repo.listUpcomingFor(viewer.accountId, listSince());
      const matches = await toMatches(viewer, rows);
      return matches.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    },

    async getSummary(matchId) {
      const m = await repo.findMatch(matchId);
      return m
        ? {
            id: m.id,
            sport: m.sport,
            startsAt: m.startsAt,
            playersTotal: m.playersTotal,
            playersIn: playersIn(m),
            status: m.status,
            organizerAccountId: m.organizerAccountId,
          }
        : null;
    },

    async getRequestOf(matchId, playerAccountId) {
      const r = await repo.findRequestFor(matchId, playerAccountId);
      return r ? { id: r.id, status: r.status } : null;
    },
  };
}
