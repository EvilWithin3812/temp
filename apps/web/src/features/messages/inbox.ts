import type { Conversation, MatchChat, RideChat } from '@circle/shared';
import { useMatchChats } from '../matchChat/hooks';
import { useRideChats } from '../rideChat/hooks';
import { useConversations } from './hooks';

/**
 * Plans → Messages: one-to-one DMs and the ride and game group chats I'm in, in one list by latest
 * activity. Derived on the client from three reads (`messages.list`, `rides.chats`, `sports.chats`);
 * none is stored here.
 */
export type InboxItem =
  | { kind: 'dm'; key: string; updatedAt: string; unread: number; conversation: Conversation }
  | { kind: 'group'; key: string; updatedAt: string; unread: number; chat: RideChat }
  | { kind: 'game'; key: string; updatedAt: string; unread: number; chat: MatchChat };

/** DMs and group chats merged, most recently active first. */
export function mergeInbox(conversations: Conversation[], chats: RideChat[], games: MatchChat[] = []): InboxItem[] {
  const items: InboxItem[] = [
    ...conversations.map((c): InboxItem => ({ kind: 'dm', key: `dm:${c.id}`, updatedAt: c.updatedAt, unread: c.unread, conversation: c })),
    ...chats.map((c): InboxItem => ({ kind: 'group', key: `ride:${c.rideId}`, updatedAt: c.updatedAt, unread: c.unread, chat: c })),
    ...games.map((c): InboxItem => ({ kind: 'game', key: `game:${c.matchId}`, updatedAt: c.updatedAt, unread: c.unread, chat: c })),
  ];
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * The merged list. Pending until the DMs are in; if only the group chats fail to load, the DMs
 * still show (the group chats come back on the next refresh).
 */
export function useInbox() {
  const conversations = useConversations();
  const chats = useRideChats();
  const games = useMatchChats();
  const settled = (q: { isPending: boolean; fetchStatus: string }) => !q.isPending || q.fetchStatus === 'idle';
  return {
    isPending: conversations.isPending || !settled(chats) || !settled(games),
    isError: conversations.isError,
    data: conversations.data ? mergeInbox(conversations.data, chats.data ?? [], games.data ?? []) : undefined,
  };
}

/** Unread across DMs and group chats: the Plans tab badge and the Messages subtitle. */
export function useMessagesUnread(): number {
  return useInbox().data?.reduce((n, item) => n + item.unread, 0) ?? 0;
}
