import {
  compareMatches,
  MATCH_LIST_GRACE_MS,
  type CreateMatchInput,
  type JoinRequest,
  type Match,
  type MyJoinRequest,
} from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { DmDirectory } from '../chat';
import type { MatchSubject, NotificationSender } from '../notifications';
import { transitionMatch } from './matchState';
import { transitionRequest } from './requestState';
import type { SportsRepository } from './repository';
import type { MatchRecord, MatchSummary, RequestRecord } from './types';
import type { StatsCounter } from '../stats';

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
 * - Privacy: matches and match DMs show the organizer's first name only, never an enrollment
 *   number. People are author ids (`viewer.authorId`), never account ids.
 * - The bell (through `NotificationSender`, after the change commits, never failing it): a new
 *   join request rings the organizer; accepting or declining rings the player. Each links to the
 *   DM and names the game (sport and time), never a person.
 * - Staff and faculty: unlike Buy & Sell, nothing in Sports shows an enrollment number, so staff
 *   (who have none) may organize and join matches like students. No `viewer.enrollment` check.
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
  getRequestOf(matchId: string, playerAuthorId: string): Promise<JoinRequest | null>;
}

export interface SportsServiceDeps {
  repo: SportsRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  dms: DmDirectory;
  /** Admin page counters: games, players joined, Sports opened. */
  stats: StatsCounter;
  /** The bell: join requests and decisions. */
  notifications: NotificationSender;
  now: Clock;
}

const playersIn = (m: MatchRecord) => m.playersAlreadyIn + m.acceptedCount;

/** My side of a request as the Match card shows it: withdrawn reads as never asked (`left`, `removed`, `promoted` are rides-only). */
function myRequestOf(r: RequestRecord | undefined): MyJoinRequest {
  switch (r?.status) {
    case 'requested':
    case 'accepted':
    case 'declined':
      return r.status;
    default:
      return 'none';
  }
}

const matchSubject = (m: MatchRecord): MatchSubject => ({ kind: 'match', sport: m.sport, startsAt: m.startsAt });

export function createSportsService({ repo, accounts, dms, stats, notifications, now }: SportsServiceDeps): SportsService {
  const listSince = () => new Date(now().getTime() - MATCH_LIST_GRACE_MS);
  const isUpcoming = (m: MatchRecord) =>
    (m.status === 'recruiting' || m.status === 'full') && m.startsAt > listSince();
  const subjectOf = (matchId: string) => ({ kind: 'match', id: matchId }) as const;

  async function toMatches(viewer: Viewer, rows: MatchRecord[]): Promise<Match[]> {
    const others = rows.filter((m) => m.organizerAuthorId !== viewer.authorId);
    const [profiles, myRequests, myDms] = await Promise.all([
      accounts.getPublicProfiles(rows.map((m) => m.organizerAuthorId)),
      repo.listRequestsByPlayer(viewer.authorId, others.map((m) => m.id)),
      dms.idsStartedBy(viewer.authorId, 'match'),
    ]);
    const requestByMatch = new Map(myRequests.map((r) => [r.matchId, r]));
    return rows.flatMap((m) => {
      const organizer = profiles.get(m.organizerAuthorId);
      if (!organizer) return []; // organizer unknown: don't show the match
      const isMine = m.organizerAuthorId === viewer.authorId;
      const match: Match = {
        id: m.id,
        sport: m.sport,
        startsAt: m.startsAt.toISOString(),
        playersTotal: m.playersTotal,
        playersIn: playersIn(m),
        status: m.status,
        organizer: { name: organizer.name }, // first name only (privacy)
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
    if (match.organizerAuthorId === viewer.authorId) throw new AppError('forbidden', ownMessage);
    return match;
  }

  const openDm = (viewer: Viewer, match: MatchRecord) =>
    dms.openFor({ subject: subjectOf(match.id), starterAuthorId: viewer.authorId, ownerAuthorId: match.organizerAuthorId });

  /** A request the viewer organizes the match of. Anyone else gets 404 (existence not revealed). */
  async function organizersRequest(viewer: Viewer, requestId: string): Promise<{ request: RequestRecord; match: MatchRecord }> {
    const request = await repo.findRequest(requestId);
    const match = request ? await repo.findMatch(request.matchId) : null;
    if (!request || !match || match.organizerAuthorId !== viewer.authorId) {
      throw new AppError('not_found', 'Request not found');
    }
    return { request, match };
  }

  const changed = () => new AppError('conflict', 'This request changed meanwhile; refresh and try again');

  /** Rings the player's bell about the organizer's decision, linking to their DM with the organizer. */
  const tellPlayer = (kind: 'match_accepted' | 'match_declined', match: MatchRecord, playerAuthorId: string) =>
    notifications.conversationEvent({
      kind,
      recipientAuthorId: playerAuthorId,
      actorAuthorId: match.organizerAuthorId,
      about: async () => {
        const conversationId = await dms.findFor({
          subject: subjectOf(match.id),
          starterAuthorId: playerAuthorId,
          ownerAuthorId: match.organizerAuthorId,
        });
        return conversationId ? { conversationId, subject: matchSubject(match) } : null;
      },
    });

  return {
    async list(viewer) {
      const rows = await repo.listUpcoming(listSince());
      const matches = await toMatches(viewer, rows);
      await stats.count('open.sports');
      return matches.sort(compareMatches);
    },

    async create(viewer, input) {
      const startsAt = new Date(input.startsAt);
      if (Number.isNaN(startsAt.getTime())) throw new AppError('invalid', 'startsAt: not a valid time');
      if (startsAt <= now()) throw new AppError('invalid', 'startsAt: the game must start in the future');
      const row = await repo.insertMatch({
        organizerAuthorId: viewer.authorId,
        sport: input.sport,
        startsAt,
        playersTotal: input.playersTotal,
        playersAlreadyIn: input.playersAlreadyIn,
        venue: null,
        level: null,
        createdAt: now(),
      });
      await stats.count('match.created');
      return toMatch(viewer, row);
    },

    async requestToJoin(viewer, matchId) {
      const match = await othersMatch(viewer, matchId, "You can't join your own game");
      const existing = await repo.findRequestFor(matchId, viewer.authorId);
      // Idempotent: asking again while requested / accepted just reopens the DM.
      if (existing && (existing.status === 'requested' || existing.status === 'accepted')) return openDm(viewer, match);

      if (!isUpcoming(match)) throw new AppError('conflict', 'This game has already happened or was cancelled');
      if (match.status !== 'recruiting') throw new AppError('conflict', 'This game is full');

      if (existing) {
        const next = transitionRequest(existing.status, 'requested');
        if (!(await repo.updateRequestStatus(existing.id, existing.status, next, null))) throw changed();
      } else if (!(await repo.insertRequest({ matchId, playerAuthorId: viewer.authorId, createdAt: now() }))) {
        // Lost a race with a parallel "I'm in" from the same player: theirs created it (and rings the bell).
        const raced = await repo.findRequestFor(matchId, viewer.authorId);
        if (raced?.status !== 'requested') throw changed();
        return openDm(viewer, match);
      }
      const dm = await openDm(viewer, match);
      await notifications.conversationEvent({
        kind: 'match_request',
        recipientAuthorId: match.organizerAuthorId,
        actorAuthorId: viewer.authorId,
        about: async () => ({ conversationId: dm.conversationId, subject: matchSubject(match) }),
      });
      return dm;
    },

    async messageOrganizer(viewer, matchId) {
      const match = await othersMatch(viewer, matchId, "You can't message yourself about your own game");
      const existing = await dms.findFor({
        subject: subjectOf(matchId),
        starterAuthorId: viewer.authorId,
        ownerAuthorId: match.organizerAuthorId,
      });
      if (existing) return { conversationId: existing };
      if (!isUpcoming(match)) throw new AppError('conflict', 'This game has already happened or was cancelled');
      return openDm(viewer, match);
    },

    async decide(viewer, requestId, decision) {
      const { request, match } = await organizersRequest(viewer, requestId);
      if (decision === 'decline') {
        const next = transitionRequest(request.status, 'declined');
        if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
        await tellPlayer('match_declined', match, request.playerAuthorId);
        return;
      }
      transitionRequest(request.status, 'accepted'); // 409 unless requested
      // Accept fills one spot; the last one makes the match full. One transaction with the
      // match locked, so two concurrent accepts can't overfill it.
      const accepted = await repo.withLockedMatch(match.id, async (locked, tx) => {
        if (locked.status !== 'recruiting') {
          throw new AppError('conflict', locked.status === 'full' ? 'This game is full' : 'This game is no longer recruiting');
        }
        if (!(await tx.updateRequestStatus(request.id, 'requested', 'accepted', now()))) throw changed();
        if (playersIn(locked) + 1 >= locked.playersTotal) {
          const next = transitionMatch(locked.status, 'full');
          if (!(await tx.updateMatchStatus(locked.status, next))) throw changed();
        }
        return true;
      });
      // After the commit: one player in (null: the match is gone).
      if (!accepted) return;
      await stats.count('match.joined');
      await tellPlayer('match_accepted', match, request.playerAuthorId);
    },

    async withdraw(viewer, requestId) {
      const request = await repo.findRequest(requestId);
      if (!request || request.playerAuthorId !== viewer.authorId) throw new AppError('not_found', 'Request not found');
      const next = transitionRequest(request.status, 'withdrawn');
      if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
    },

    async mine(viewer) {
      const rows = await repo.listUpcomingFor(viewer.authorId, listSince());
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
            organizerAuthorId: m.organizerAuthorId,
          }
        : null;
    },

    async getRequestOf(matchId, playerAuthorId) {
      const r = await repo.findRequestFor(matchId, playerAuthorId);
      return r ? { id: r.id, status: r.status } : null;
    },
  };
}
