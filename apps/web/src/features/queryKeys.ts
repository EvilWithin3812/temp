import type { AdminRange } from '@circle/shared';
import type { FeedQuery, ReplySort } from '../api';
import type { PeopleFilters } from './admin/adminUrl';

/** Every React Query key in one place, so invalidation stays consistent. */
export const qk = {
  me: ['me'] as const,
  pendingDetails: ['pendingDetails'] as const,
  feed: (q?: FeedQuery) => (q ? (['feed', q] as const) : (['feed'] as const)),
  post: (id: string) => ['post', id] as const,
  replies: (id: string, sort?: ReplySort) => (sort ? (['replies', id, sort] as const) : (['replies', id] as const)),
  notifications: ['notifications'] as const,
  /** "New posts ↑" count. Not under `feed`: feed-wide cache edits must never touch it. */
  newPosts: (flair: FeedQuery['flair'], since: string) => ['newPosts', flair, since] as const,
  rides: ['rides'] as const,
  ride: (id: string) => ['ride', id] as const,
  /** Upcoming rides I host or was accepted into (Plans). */
  myRides: ['myRides'] as const,
  /** Ride group chats I'm in (Plans → Messages, with the DMs). */
  rideChats: ['rideChats'] as const,
  rideChat: (rideId: string) => ['rideChat', rideId] as const,
  rideChatMessages: (rideId: string) => ['rideChatMessages', rideId] as const,
  listings: ['listings'] as const,
  matches: ['matches'] as const,
  match: (id: string) => ['match', id] as const,
  /** Upcoming matches I organize or was accepted into (Plans). */
  myMatches: ['myMatches'] as const,
  /** Game group chats I'm in (Plans → Messages, with the DMs and ride group chats). */
  matchChats: ['matchChats'] as const,
  matchChat: (matchId: string) => ['matchChat', matchId] as const,
  matchChatMessages: (matchId: string) => ['matchChatMessages', matchId] as const,
  lost: ['lost'] as const,
  lostItem: (id: string) => ['lostItem', id] as const,
  myPosts: ['myPosts'] as const,
  /** You → Notifications switches. */
  notificationSettings: ['notificationSettings'] as const,
  /** Posts I saved (You → Saved). */
  savedPosts: ['savedPosts'] as const,
  /** DMs about a listing, a match, a ride or a Lost & Found post (Plans → Messages, with ride and game group chats). */
  conversations: ['conversations'] as const,
  conversation: (id: string) => ['conversation', id] as const,
  dmMessages: (id: string) => ['dmMessages', id] as const,
  devAccounts: ['devAccounts'] as const,
  /** The admin page (admins only; everyone else gets `not_found`). */
  adminOverview: (range: AdminRange) => ['admin', 'overview', range] as const,
  adminPeople: (filters: PeopleFilters) => ['admin', 'people', filters] as const,
  adminActivity: (range: AdminRange) => ['admin', 'activity', range] as const,
  adminSystem: ['admin', 'system'] as const,
};
