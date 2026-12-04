import type { Conversation } from '@circle/shared';
import { useMatchChats } from '../matchChat/hooks';
import { useRideChats } from '../rideChat/hooks';
import { useMyRides } from '../rides/hooks';
import { useMyMatches } from '../sports/hooks';
import { useConversations } from './hooks';

/**
 * Plans → Messages is people only: one-to-one DMs. Group chats belong to their ride or game and
 * live on Plans (see `useGroupUnread`). Derived on the client; nothing is stored here.
 *
 * - `requests`: someone asked for a seat in my ride or a spot in my game and is still waiting for
 *   my answer (I'm the host / organizer and their request is `requested`). Always on top, never
 *   hidden away.
 * - `chats`: every other DM (Buy & Sell, Lost & Found, my own requests, chats with a host).
 */
export interface Inbox {
  requests: Conversation[];
  chats: Conversation[];
}

/** A DM waiting for my Accept / Decline. */
export function isRequestToMe(c: Conversation): boolean {
  if (c.subject.kind !== 'ride' && c.subject.kind !== 'match') return false;
  return c.role === 'organizer' && c.subject.request?.status === 'requested';
}

const latestFirst = (a: Conversation, b: Conversation) => b.updatedAt.localeCompare(a.updatedAt);

/** Requests to me, then all other DMs; each latest activity first. */
export function splitInbox(conversations: Conversation[]): Inbox {
  const sorted = [...conversations].sort(latestFirst);
  return { requests: sorted.filter(isRequestToMe), chats: sorted.filter((c) => !isRequestToMe(c)) };
}

export function useInbox() {
  const conversations = useConversations();
  return {
    isPending: conversations.isPending,
    isError: conversations.isError,
    data: conversations.data ? splitInbox(conversations.data) : undefined,
  };
}

/** Unread across my DMs: the Messages tab count. */
export function useDmUnread(): number {
  return useConversations().data?.reduce((n, c) => n + c.unread, 0) ?? 0;
}

/**
 * Unread per ride and per game group chat (keyed by ride / match id), and their total: the Plans tab
 * count. Only chats whose ride or game is a Plans row right now (`useMyRides` / `useMyMatches`, the
 * same lists Plans shows), so the count never points at a row that's gone and can't be cleared.
 */
export function useGroupUnread(): { rides: ReadonlyMap<string, number>; games: ReadonlyMap<string, number>; total: number } {
  const shownRides = new Set(useMyRides().data?.map((r) => r.id));
  const shownGames = new Set(useMyMatches().data?.map((m) => m.id));
  const rides = (useRideChats().data ?? []).filter((c) => shownRides.has(c.rideId));
  const games = (useMatchChats().data ?? []).filter((c) => shownGames.has(c.matchId));
  const total = [...rides, ...games].reduce((n, c) => n + c.unread, 0);
  return {
    rides: new Map(rides.map((c) => [c.rideId, c.unread])),
    games: new Map(games.map((c) => [c.matchId, c.unread])),
    total,
  };
}

/** Everything unread, DMs and group chats: the badge on the nav's Plans tab. */
export function useMessagesUnread(): number {
  return useDmUnread() + useGroupUnread().total;
}
