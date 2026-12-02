import type { Conversation, RideChat } from '@circle/shared';
import { useRideChats } from '../rideChat/hooks';
import { useConversations } from './hooks';

/**
 * Plans → Messages: one-to-one DMs and the ride group chats I'm in, in one list by latest activity.
 * Derived on the client from two reads (`messages.list`, `rides.chats`); neither is stored here.
 */
export type InboxItem =
  | { kind: 'dm'; key: string; updatedAt: string; unread: number; conversation: Conversation }
  | { kind: 'group'; key: string; updatedAt: string; unread: number; chat: RideChat };

/** DMs and group chats merged, most recently active first. */
export function mergeInbox(conversations: Conversation[], chats: RideChat[]): InboxItem[] {
  const items: InboxItem[] = [
    ...conversations.map((c): InboxItem => ({ kind: 'dm', key: `dm:${c.id}`, updatedAt: c.updatedAt, unread: c.unread, conversation: c })),
    ...chats.map((c): InboxItem => ({ kind: 'group', key: `ride:${c.rideId}`, updatedAt: c.updatedAt, unread: c.unread, chat: c })),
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
  const groupsSettled = !chats.isPending || chats.fetchStatus === 'idle';
  return {
    isPending: conversations.isPending || !groupsSettled,
    isError: conversations.isError,
    data: conversations.data ? mergeInbox(conversations.data, chats.data ?? []) : undefined,
  };
}

/** Unread across DMs and group chats: the Plans tab badge and the Messages subtitle. */
export function useMessagesUnread(): number {
  return useInbox().data?.reduce((n, item) => n + item.unread, 0) ?? 0;
}
