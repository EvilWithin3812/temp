import { CHAT_KEEP_AFTER_PLAN_MS } from '@circle/shared';
import {
  compareMatches,
  MATCH_LIST_GRACE_MS,
  type CreateMatchInput,
  type JoinRequest,
  type Match,
  type MyJoinRequest,
} from '@circle/shared';
import { campusWhen } from '../../campusTime';
import type { Clock } from '../../clock';
import type { LinkPreview } from '../../http/sharePage';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { DmDirectory } from '../chat';
import type { MatchSubject, NotificationSender } from '../notifications';
import type { StatsCounter } from '../stats';
import { createMatchGroupChat, playersIn, type MatchGroupChat } from './groupChat';
import { transitionMatch } from './matchState';
import { acceptedByMatch, matchMembers } from './members';
import type { LockedMatchTx, SportsRepository } from './repository';
import { transitionRequest } from './requestState';
import type { MatchRecord, MatchSummary, RequestRecord } from './types';
import { isUpcoming } from './upcoming';

export type JoinDecision = 'accept' | 'decline';

/**
 * Sports (docs/TECH.md → Sports API, State machines → Match, Join request, Game group chat). Owned
 * by the sports module: only this service changes a match's status, organizer or a request's
 * status, and only through `transitionMatch` / `transitionRequest`.
 *
 * - "I'm in" files a join request and opens a DM with the organizer (via chat's `DmDirectory`). The
 *   organizer accepts (one spot filled, the player joins the game's group chat; the last spot makes
 *   the match `full`) or declines; the player can withdraw while `requested`.
 * - An accepted player can leave before the start; the organizer can remove one (final). Either
 *   frees the spot (full → recruiting).
 * - The organizer leaves: the player accepted first becomes the organizer (`promoted`), every
 *   waiting request is declined (`declinedBecauseHostLeft`; asking again goes to the new organizer
 *   in a new DM), and the old organizer's DMs about the game turn read-only. With no accepted
 *   player the match is `cancelled`. The guests the organizer brought stay counted (decision 34).
 * - "Upcoming" = recruiting or full, and started less than `MATCH_LIST_GRACE_MS` ago.
 * - Privacy: matches, members and match DMs show first names only, never an enrollment number.
 *   People are author ids (`viewer.authorId`), never account ids.
 * - The bell (through `NotificationSender`, after the change commits, never failing it): a new
 *   join request rings the organizer; accepting, declining or removing rings the player. Each links
 *   to the DM and names the game (sport and time), never a person.
 * - Staff and faculty: nothing in Sports shows an enrollment number, so staff (who have none) may
 *   organize and join matches like students. No `viewer.enrollment` check.
 */
export interface SportsService extends MatchGroupChat {
  /** Upcoming matches, recruiting first then full (`compareMatches`). */
  list(viewer: Viewer): Promise<Match[]>;
  /** One match (any status, like a ride). 404 unknown. */
  get(viewer: Viewer, matchId: string): Promise<Match>;
  /** Organizer = viewer. 400 if `startsAt` isn't a future time. */
  create(viewer: Viewer, input: CreateMatchInput): Promise<Match>;
  /** "I'm in": join request + DM. 404 unknown, 403 own or removed, 409 not recruiting; idempotent while requested/accepted. */
  requestToJoin(viewer: Viewer, matchId: string): Promise<{ conversationId: string }>;
  /** DM without a request. 404 unknown, 403 own, 409 unless upcoming (or the DM already exists). */
  messageOrganizer(viewer: Viewer, matchId: string): Promise<{ conversationId: string }>;
  /** Organizer only (404 for anyone else); must be `requested` (409); accept needs `recruiting` (409). */
  decide(viewer: Viewer, requestId: string, decision: JoinDecision): Promise<void>;
  /** Organizer only (404 for anyone else): an accepted player → `removed`. Before the start (409). */
  remove(viewer: Viewer, requestId: string): Promise<void>;
  /** The player only (404 otherwise); must be `requested` (409). */
  withdraw(viewer: Viewer, requestId: string): Promise<void>;
  /**
   * An accepted player gives their spot back, or the organizer hands the game over (or cancels it
   * when no accepted player is left). Before the start, while recruiting or full (409). 404 unknown.
   */
  leave(viewer: Viewer, matchId: string): Promise<void>;
  /** Upcoming matches I organize or was accepted into, soonest first. */
  mine(viewer: Viewer): Promise<Match[]>;

  // For the chat module (its `MatchSubjects` port).
  getSummary(matchId: string): Promise<MatchSummary | null>;
  /** The player's join request on the match, if they ever asked. */
  getRequestOf(matchId: string, playerAuthorId: string): Promise<JoinRequest | null>;
  /** The DM's owner (`ownerAuthorId`) still organizes the match. A DM with a former organizer is read-only. */
  canReply(matchId: string, playerAuthorId: string, ownerAuthorId: string): Promise<boolean>;

  // Chat clean-up (decision 45): chats erase themselves 24 h after the game starts or is cancelled.
  /** Of `matchIds`, those whose chats are due to be erased at `at` (for chat's DMs). */
  chatsDueAmong(matchIds: readonly string[], at: Date): Promise<string[]>;
  /** Games whose group chat is due to be erased at `at`. */
  groupChatsDue(at: Date): Promise<string[]>;
  /** Erases those games' group chats (lines and read cursors); the games stay. */
  eraseGroupChats(matchIds: readonly string[]): Promise<void>;

  /** What a shared link may show (decision 43): a game still recruiting that hasn't started, or null when it's no longer available. Never a person. */
  linkPreview(matchId: string): Promise<LinkPreview | null>;
}

export interface SportsServiceDeps {
  repo: SportsRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  dms: DmDirectory;
  /** Admin page counters: games, players joined, left and removed, Sports opened. */
  stats: StatsCounter;
  /** The bell: join requests and decisions. */
  notifications: NotificationSender;
  now: Clock;
}

/** My side of a request as the Match card shows it: withdrawn, left or promoted read as never asked. */
function myRequestOf(r: RequestRecord | undefined): MyJoinRequest {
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

function toJoinRequest(r: RequestRecord): JoinRequest {
  const request: JoinRequest = { id: r.id, status: r.status };
  if (r.declinedBecauseHostLeft) request.declinedBecauseHostLeft = true;
  return request;
}

const matchSubject = (m: MatchRecord): MatchSubject => ({ kind: 'match', sport: m.sport, startsAt: m.startsAt });

export function createSportsService({ repo, accounts, dms, stats, notifications, now }: SportsServiceDeps): SportsService {
  const listSince = () => new Date(now().getTime() - MATCH_LIST_GRACE_MS);
  const subjectOf = (matchId: string) => ({ kind: 'match', id: matchId }) as const;
  const groupChat = createMatchGroupChat({ repo, accounts, notifications, now });

  async function toMatches(viewer: Viewer, rows: MatchRecord[]): Promise<Match[]> {
    const ids = rows.map((m) => m.id);
    const others = rows.filter((m) => m.organizerAuthorId !== viewer.authorId);
    const [accepted, myRequests, myDms] = await Promise.all([
      repo.listAccepted(ids),
      repo.listRequestsByPlayer(viewer.authorId, others.map((m) => m.id)),
      dms.startedBy(viewer.authorId, 'match'),
    ]);
    const profiles = await accounts.getPublicProfiles([
      ...rows.map((m) => m.organizerAuthorId),
      ...accepted.map((q) => q.playerAuthorId),
    ]);
    const playersByMatch = acceptedByMatch(accepted);
    const requestByMatch = new Map(myRequests.map((r) => [r.matchId, r]));
    /** `${matchId}:${organizerAuthorId}` → my DM with that organizer about that match. */
    const dmWith = new Map(myDms.map((d) => [`${d.subjectId}:${d.ownerAuthorId}`, d.conversationId]));

    return rows.flatMap((m) => {
      const members = matchMembers(viewer.authorId, m.organizerAuthorId, playersByMatch.get(m.id) ?? [], profiles);
      const organizer = members?.[0];
      if (!members || !organizer) return []; // organizer unknown: don't show the match
      const isMine = m.organizerAuthorId === viewer.authorId;
      const myRequest = isMine ? 'none' : myRequestOf(requestByMatch.get(m.id));
      const match: Match = {
        id: m.id,
        sport: m.sport,
        startsAt: m.startsAt.toISOString(),
        playersTotal: m.playersTotal,
        playersIn: playersIn(m),
        status: m.status,
        organizer: { name: organizer.name }, // first name only (privacy)
        members,
        guests: Math.max(0, m.playersAlreadyIn - 1),
        isMine,
        myRequest,
        // My DM with the current organizer only: one with a former organizer is read-only history.
        conversationId: isMine ? null : (dmWith.get(`${m.id}:${m.organizerAuthorId}`) ?? null),
        inGroupChat: m.status !== 'cancelled' && (isMine || myRequest === 'accepted'),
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

  /** `asked`: a new join request, so the DM comes back for an organizer who had deleted it. */
  const openDm = (viewer: Viewer, match: MatchRecord, asked = false) =>
    dms.openFor({ subject: subjectOf(match.id), starterAuthorId: viewer.authorId, ownerAuthorId: match.organizerAuthorId, awaitsOwner: asked });

  const notFoundRequest = () => new AppError('not_found', 'Request not found');

  /** A request the viewer organizes the match of. Anyone else gets 404 (existence not revealed). */
  async function organizersRequest(viewer: Viewer, requestId: string): Promise<{ request: RequestRecord; match: MatchRecord }> {
    const request = await repo.findRequest(requestId);
    const match = request ? await repo.findMatch(request.matchId) : null;
    if (!request || !match || match.organizerAuthorId !== viewer.authorId) throw notFoundRequest();
    return { request, match };
  }

  const changed = () => new AppError('conflict', 'This request changed meanwhile; refresh and try again');

  /**
   * Rings the player's bell about the organizer's decision, linking to their DM with that organizer
   * (`organizerAuthorId`: the organizer who decided, who may have just left).
   */
  const tellPlayer = (
    kind: 'match_accepted' | 'match_declined' | 'match_removed',
    match: MatchRecord,
    organizerAuthorId: string,
    playerAuthorId: string,
  ) =>
    notifications.conversationEvent({
      kind,
      recipientAuthorId: playerAuthorId,
      actorAuthorId: organizerAuthorId,
      about: async () => {
        const conversationId = await dms.findFor({
          subject: subjectOf(match.id),
          starterAuthorId: playerAuthorId,
          ownerAuthorId: organizerAuthorId,
        });
        return conversationId ? { conversationId, subject: matchSubject(match) } : null;
      },
    });

  /** Leaving or removing someone: only before the start, while the game takes players. */
  function assertBeforeStart(m: MatchRecord, at: Date): void {
    if (m.status !== 'recruiting' && m.status !== 'full') {
      throw new AppError('conflict', "This game isn't running any more");
    }
    if (m.startsAt <= at) throw new AppError('conflict', 'This game has already started');
  }

  /** A spot was freed under the lock: a `full` match recruits again. */
  async function reopenIfFull(locked: MatchRecord, tx: LockedMatchTx): Promise<void> {
    if (locked.status !== 'full') return;
    if (!(await tx.updateMatchStatus('full', transitionMatch('full', 'recruiting')))) throw changed();
  }

  /** A chat event line about `authorId`, in the same transaction as the change it records. */
  const event = (tx: LockedMatchTx, kind: 'joined' | 'left' | 'removed' | 'host', authorId: string, sentAt: Date) =>
    tx.insertChatMessage({ authorId, kind, text: null, sentAt });

  /** An accepted player gives their spot back. */
  async function playerLeaves(viewer: Viewer, match: MatchRecord): Promise<void> {
    const request = await repo.findRequestFor(match.id, viewer.authorId);
    if (request?.status !== 'accepted') throw new AppError('conflict', "You aren't in this game");
    // Re-checked under the lock: the match (or my request) may change meanwhile.
    const left = await repo.withLockedMatch(match.id, async (locked, tx) => {
      const at = now();
      assertBeforeStart(locked, at);
      const next = transitionRequest(request.status, 'left');
      if (!(await tx.updateRequestStatus(request.id, 'accepted', next, at))) throw changed();
      await reopenIfFull(locked, tx);
      await event(tx, 'left', viewer.authorId, at);
      return true;
    });
    if (!left) return;
    await stats.count('match.left');
    await notifications.leftGroupChat(viewer.authorId, { kind: 'match', matchId: match.id });
  }

  /**
   * The organizer leaves: the player accepted first becomes the organizer, or the match is
   * cancelled when nobody else is in it. Every waiting request is declined (`declinedBecauseHostLeft`).
   */
  async function organizerLeaves(viewer: Viewer, match: MatchRecord): Promise<void> {
    const outcome = await repo.withLockedMatch(match.id, async (locked, tx) => {
      if (locked.organizerAuthorId !== viewer.authorId) throw changed(); // handed over meanwhile
      const at = now();
      assertBeforeStart(locked, at);
      const waiting = await tx.declineWaitingBecauseHostLeft(at);
      const accepted = await tx.listAccepted();
      const [next] = accepted;
      if (!next) {
        const cancelled = transitionMatch(locked.status, 'cancelled');
        if (!(await tx.updateMatchStatus(locked.status, cancelled, at))) throw changed();
        return { waiting, handOver: null };
      }
      const promoted = transitionRequest(next.status, 'promoted');
      if (!(await tx.updateRequestStatus(next.id, 'accepted', promoted, at))) throw changed();
      if (!(await tx.setOrganizer(viewer.authorId, next.playerAuthorId))) throw changed();
      // The old organizer is out and the new one moves from the accepted players into
      // playersAlreadyIn's organizer slot: one fewer player in.
      await reopenIfFull(locked, tx);
      await event(tx, 'left', viewer.authorId, at);
      // 1 ms later, so "left" always reads before "host" (lines are ordered by time).
      await event(tx, 'host', next.playerAuthorId, new Date(at.getTime() + 1));
      // The members now: the new organizer and the other accepted players.
      return { waiting, handOver: { newHost: next.playerAuthorId, members: accepted.map((q) => q.playerAuthorId) } };
    });
    if (!outcome) return;
    // The organizer who left is out of the group chat: their bell items about it go.
    await notifications.leftGroupChat(viewer.authorId, { kind: 'match', matchId: match.id });
    // After the commit: each waiting player hears from their DM with the organizer who left, and
    // the members hear the game has a new organizer (the new one in their own words).
    // The organizer leaving isn't counted as a player leaving (`match.left`), like Rides.
    for (const playerAuthorId of outcome.waiting) await tellPlayer('match_declined', match, viewer.authorId, playerAuthorId);
    if (outcome.handOver) {
      await notifications.newHost({
        group: { kind: 'match', matchId: match.id, subject: matchSubject(match) },
        memberAuthorIds: outcome.handOver.members,
        newHostAuthorId: outcome.handOver.newHost,
        formerHostAuthorId: viewer.authorId,
      });
    }
  }

  return {
    ...groupChat,

    async list(viewer) {
      const rows = await repo.listUpcoming(listSince());
      const matches = await toMatches(viewer, rows);
      await stats.count('open.sports');
      return matches.sort(compareMatches);
    },

    async get(viewer, matchId) {
      const row = await repo.findMatch(matchId);
      if (!row) throw new AppError('not_found', 'Match not found');
      return toMatch(viewer, row);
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
      if (existing?.status === 'removed') throw new AppError('forbidden', 'The organizer removed you from this game');
      // Idempotent: asking again while requested / accepted just reopens the DM (always with the
      // current organizer: a hand-over declines every waiting request).
      if (existing && (existing.status === 'requested' || existing.status === 'accepted')) return openDm(viewer, match);

      if (!isUpcoming(match, now())) throw new AppError('conflict', 'This game has already happened or was cancelled');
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
      const dm = await openDm(viewer, match, true);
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
      if (!isUpcoming(match, now())) throw new AppError('conflict', 'This game has already happened or was cancelled');
      return openDm(viewer, match);
    },

    async decide(viewer, requestId, decision) {
      const { request, match } = await organizersRequest(viewer, requestId);
      if (decision === 'decline') {
        const next = transitionRequest(request.status, 'declined');
        if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
        await tellPlayer('match_declined', match, viewer.authorId, request.playerAuthorId);
        return;
      }
      transitionRequest(request.status, 'accepted'); // 409 unless requested
      // Accept fills one spot and joins the group chat; the last one makes the match full. One
      // transaction with the match locked, so two concurrent accepts can't overfill it.
      const accepted = await repo.withLockedMatch(match.id, async (locked, tx) => {
        if (locked.organizerAuthorId !== viewer.authorId) throw notFoundRequest(); // not the organizer any more
        if (locked.status !== 'recruiting') {
          throw new AppError('conflict', locked.status === 'full' ? 'This game is full' : 'This game is no longer recruiting');
        }
        const at = now();
        if (!(await tx.updateRequestStatus(request.id, 'requested', 'accepted', at))) throw changed();
        await event(tx, 'joined', request.playerAuthorId, at);
        if (playersIn(locked) + 1 >= locked.playersTotal) {
          const next = transitionMatch(locked.status, 'full');
          if (!(await tx.updateMatchStatus(locked.status, next))) throw changed();
        }
        return true;
      });
      // After the commit: one player in (null: the match is gone).
      if (!accepted) return;
      await stats.count('match.joined');
      await tellPlayer('match_accepted', match, viewer.authorId, request.playerAuthorId);
    },

    async remove(viewer, requestId) {
      const { request, match } = await organizersRequest(viewer, requestId);
      transitionRequest(request.status, 'removed'); // 409 unless accepted
      const removed = await repo.withLockedMatch(match.id, async (locked, tx) => {
        if (locked.organizerAuthorId !== viewer.authorId) throw notFoundRequest(); // not the organizer any more
        const at = now();
        assertBeforeStart(locked, at);
        if (!(await tx.updateRequestStatus(request.id, 'accepted', 'removed', at))) throw changed();
        await reopenIfFull(locked, tx);
        await event(tx, 'removed', request.playerAuthorId, at);
        return true;
      });
      if (!removed) return;
      await stats.count('match.removed');
      await notifications.leftGroupChat(request.playerAuthorId, { kind: 'match', matchId: match.id });
      await tellPlayer('match_removed', match, viewer.authorId, request.playerAuthorId);
    },

    async withdraw(viewer, requestId) {
      const request = await repo.findRequest(requestId);
      if (!request || request.playerAuthorId !== viewer.authorId) throw notFoundRequest();
      const next = transitionRequest(request.status, 'withdrawn');
      if (!(await repo.updateRequestStatus(request.id, request.status, next, now()))) throw changed();
    },

    async chatsDueAmong(matchIds, at) {
      return repo.endedAmong(matchIds, new Date(at.getTime() - CHAT_KEEP_AFTER_PLAN_MS));
    },

    async groupChatsDue(at) {
      return repo.endedWithChat(new Date(at.getTime() - CHAT_KEEP_AFTER_PLAN_MS));
    },

    async eraseGroupChats(matchIds) {
      await repo.eraseChats(matchIds);
    },

    async linkPreview(matchId) {
      const m = await repo.findMatch(matchId);
      // Gone once it has started or was cancelled; a full one still previews, saying full.
      if (!m || (m.status !== 'recruiting' && m.status !== 'full') || m.startsAt <= now()) return null;
      const need = Math.max(0, m.playersTotal - playersIn(m));
      const needs = m.status === 'full' || need === 0 ? 'full' : `need ${need} ${need === 1 ? 'player' : 'players'}`;
      const when = campusWhen(m.startsAt);
      return {
        title: m.sport,
        // Never the venue: this page is public (docs/PRODUCT.md → Privacy).
        description: `${when} · ${needs}`,
        imageUrl: null,
        card: { chip: 'Game', text: `${m.sport} · ${when} · ${needs}`, colours: { fill: '#C0DD97', text: '#27500A' } },
      };
    },

    async leave(viewer, matchId) {
      const match = await repo.findMatch(matchId);
      if (!match) throw new AppError('not_found', 'Match not found');
      if (match.organizerAuthorId === viewer.authorId) return organizerLeaves(viewer, match);
      return playerLeaves(viewer, match);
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
      return r ? toJoinRequest(r) : null;
    },

    async canReply(matchId, _playerAuthorId, ownerAuthorId) {
      const match = await repo.findMatch(matchId);
      return match !== null && match.organizerAuthorId === ownerAuthorId;
    },
  };
}
