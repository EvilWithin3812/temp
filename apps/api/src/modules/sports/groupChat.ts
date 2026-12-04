import type { MatchChat, MatchChatMessage } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { NotificationSender } from '../notifications';
import { acceptedByMatch, matchMembers } from './members';
import type { SportsRepository } from './repository';
import type { MatchChatMessageRecord, MatchRecord } from './types';
import { isUpcoming, MATCH_CHAT_HISTORY_MS } from './upcoming';

/**
 * A game's group chat (docs/TECH.md → State machines → Game group chat). Owned by the sports
 * module; one per match, no rows of its own besides its lines and read cursors. The twin of a
 * ride's group chat (rides module), kept separate so each module owns its own chat (decision 34).
 *
 * - Members are derived, never stored: the match's current organizer and its `accepted` players.
 *   Anyone else (a waiting, declined, left or removed player, a former organizer, a stranger) gets
 *   404, as for an unknown match; a cancelled match's chat is gone (404).
 * - Lines are added under the match lock (`withLockedMatch`): messages here, after re-checking
 *   membership; events (joined, left, removed, host) by the sports service in the same transaction
 *   as the join request or match change they record.
 * - `canSend` while the game is upcoming (recruiting or full, until `MATCH_LIST_GRACE_MS` after the
 *   start); read-only after that (409 on send). Listed for `MATCH_CHAT_HISTORY_MS` after the start.
 * - Unread: lines by others after my read cursor (none yet: all of them); opening the messages
 *   moves the cursor to the newest line. A message rings every other member's bell, one item per
 *   chat ("3 new messages in a group chat"), never naming who wrote.
 * - Privacy: first names only (`from`, `members`), never an author id or enrollment number;
 *   `requestId` on members only for the organizer.
 */
export interface MatchGroupChat {
  /** Group chats I'm in, for games upcoming or started within `MATCH_CHAT_HISTORY_MS`, latest activity first. */
  chats(viewer: Viewer): Promise<MatchChat[]>;
  /** 404 unless I'm a member (and the match isn't cancelled). */
  chat(viewer: Viewer, matchId: string): Promise<MatchChat>;
  /** Oldest first; moves my read cursor to the newest line. 404 unless I'm a member. */
  chatMessages(viewer: Viewer, matchId: string): Promise<MatchChatMessage[]>;
  /** 404 unless I'm a member; 409 once the chat is read-only (`canSend` false). */
  sendChat(viewer: Viewer, matchId: string, text: string): Promise<MatchChatMessage>;
}

export interface MatchGroupChatDeps {
  repo: SportsRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  /** The bell: a message rings every other member (collapsed per chat). */
  notifications: Pick<NotificationSender, 'groupMessage'>;
  now: Clock;
}

/** Shown when a profile is gone (`from` can't be empty). Never a name we don't have. */
const UNKNOWN_NAME = 'Someone';

const notFound = () => new AppError('not_found', 'Chat not found');

export const playersIn = (m: Pick<MatchRecord, 'playersAlreadyIn' | 'acceptedCount'>) => m.playersAlreadyIn + m.acceptedCount;

export function createMatchGroupChat({ repo, accounts, notifications, now }: MatchGroupChatDeps): MatchGroupChat {
  /** The match, if the viewer is in its chat. 404 otherwise (existence not revealed). */
  async function memberMatch(viewer: Viewer, matchId: string): Promise<MatchRecord> {
    const match = await repo.findMatch(matchId);
    if (!match || match.status === 'cancelled') throw notFound();
    if (match.organizerAuthorId === viewer.authorId) return match;
    const request = await repo.findRequestFor(matchId, viewer.authorId);
    if (request?.status !== 'accepted') throw notFound();
    return match;
  }

  function toMessage(viewer: Viewer, m: MatchChatMessageRecord, names: ReadonlyMap<string, { name: string }>): MatchChatMessage {
    return {
      id: m.id,
      matchId: m.matchId,
      kind: m.kind,
      from: names.get(m.authorId)?.name ?? UNKNOWN_NAME,
      mine: m.authorId === viewer.authorId,
      text: m.text,
      sentAt: m.sentAt.toISOString(),
    };
  }

  async function toChats(viewer: Viewer, matches: readonly MatchRecord[]): Promise<MatchChat[]> {
    const ids = matches.map((m) => m.id);
    const [accepted, overviews] = await Promise.all([repo.listAccepted(ids), repo.chatOverviews(ids, viewer.authorId)]);
    const profiles = await accounts.getPublicProfiles([
      ...matches.map((m) => m.organizerAuthorId),
      ...accepted.map((q) => q.playerAuthorId),
      ...[...overviews.values()].flatMap((o) => (o.lastMessage ? [o.lastMessage.authorId] : [])),
    ]);
    const players = acceptedByMatch(accepted);
    const at = now();
    return matches.flatMap((m) => {
      const members = matchMembers(viewer.authorId, m.organizerAuthorId, players.get(m.id) ?? [], profiles);
      if (!members) return []; // organizer unknown: like the Sports card, don't show it
      const overview = overviews.get(m.id);
      const last = overview?.lastMessage ?? null;
      return [
        {
          matchId: m.id,
          match: {
            sport: m.sport,
            startsAt: m.startsAt.toISOString(),
            playersTotal: m.playersTotal,
            playersIn: playersIn(m),
            status: m.status,
          },
          members,
          amOrganizer: m.organizerAuthorId === viewer.authorId,
          lastMessage: last ? toMessage(viewer, last, profiles) : null,
          unread: overview?.unread ?? 0,
          updatedAt: (last?.sentAt ?? m.createdAt).toISOString(),
          canSend: isUpcoming(m, at),
        },
      ];
    });
  }

  return {
    async chats(viewer) {
      const since = new Date(now().getTime() - MATCH_CHAT_HISTORY_MS);
      const chats = await toChats(viewer, await repo.listChatMatchesFor(viewer.authorId, since));
      // Latest activity first; ISO strings sort like the times they name.
      return chats.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    },

    async chat(viewer, matchId) {
      const [chat] = await toChats(viewer, [await memberMatch(viewer, matchId)]);
      if (!chat) throw notFound();
      return chat;
    },

    async chatMessages(viewer, matchId) {
      await memberMatch(viewer, matchId);
      const lines = await repo.listChatMessages(matchId);
      const newest = lines[lines.length - 1];
      if (newest) await repo.advanceChatRead(matchId, viewer.authorId, newest.sentAt);
      const names = await accounts.getPublicProfiles(lines.map((m) => m.authorId));
      return lines.map((m) => toMessage(viewer, m, names));
    },

    async sendChat(viewer, matchId, text) {
      const body = text.trim();
      if (body.length === 0) throw new AppError('invalid', 'Message is empty');
      // Under the match lock, so a player removed (or an organizer who left) a moment ago can't post.
      const sent = await repo.withLockedMatch(matchId, async (locked, tx) => {
        if (locked.status === 'cancelled') throw notFound();
        const members = [locked.organizerAuthorId, ...(await tx.listAccepted()).map((q) => q.playerAuthorId)];
        if (!members.includes(viewer.authorId)) throw notFound();
        const at = now();
        if (!isUpcoming(locked, at)) throw new AppError('conflict', 'This game is over. The group chat is read-only now.');
        const message = await tx.insertChatMessage({ authorId: viewer.authorId, kind: 'text', text: body, sentAt: at });
        return { message, match: locked, members };
      });
      if (!sent) throw notFound();
      // After the commit: the other members' bells (one item per chat, never who wrote).
      await notifications.groupMessage({
        group: { kind: 'match', matchId, subject: { kind: 'match', sport: sent.match.sport, startsAt: sent.match.startsAt } },
        memberAuthorIds: sent.members,
        senderAuthorId: viewer.authorId,
      });
      const names = await accounts.getPublicProfiles([viewer.authorId]);
      return toMessage(viewer, sent.message, names);
    },
  };
}
