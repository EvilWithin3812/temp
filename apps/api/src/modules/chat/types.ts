import type { JoinRequest, Listing, LostItem, Match, Ride } from '@circle/shared';

/**
 * What a DM is about. One conversation per (subject, starter, owner): listing and Lost & Found
 * owners never change, so that is one per (subject, starter); a ride's host and a match's organizer
 * can change, and asking the new one opens a new DM.
 */
export type SubjectKind = 'listing' | 'match' | 'ride' | 'lost';
export interface SubjectRef {
  kind: SubjectKind;
  id: string;
}

/**
 * One DM. The starter (buyer / player / rider) opened it with the owner (seller / organizer / ride
 * host at the time). Author ids never leave the server.
 */
export interface ConversationRecord {
  id: string;
  subject: SubjectRef;
  starterAuthorId: string;
  ownerAuthorId: string;
  createdAt: Date;
  lastMessageAt: Date | null;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  senderAuthorId: string;
  text: string;
  sentAt: Date;
}

/** A conversation seen by one participant: latest message and their unread count. */
export interface ConversationOverview {
  conversation: ConversationRecord;
  lastMessage: MessageRecord | null;
  /** Messages from the other side sent after this participant's read cursor. */
  unread: number;
}

/** What identifies a DM. */
export interface ConversationKey {
  subject: SubjectRef;
  starterAuthorId: string;
  ownerAuthorId: string;
}

export interface NewConversation extends ConversationKey {
  createdAt: Date;
}

export interface NewMessage {
  conversationId: string;
  senderAuthorId: string;
  text: string;
  sentAt: Date;
}

// ── Ports: what chat needs from the modules that own the subjects. ──
// Chat defines them (and imports nothing from market, sports or rides), so the dependency points
// one way: those modules use chat's `DmDirectory`; the container hands their services to chat.

/** What chat shows about a listing (market's `getSummary` satisfies it). */
export interface ListingSubjects {
  getSummary(listingId: string): Promise<{
    id: string;
    title: string;
    pricePaise: number;
    status: Listing['status'];
  } | null>;
  /** Of `ids`, those whose chats are due to be erased at `at` (decision 45; each module's own rule). */
  chatsDueAmong(ids: readonly string[], at: Date): Promise<string[]>;
}

/**
 * What chat shows about a match, the player's request, and whether the DM can still be written in
 * (sports' service satisfies it; the rule lives there).
 */
export interface MatchSubjects {
  getSummary(matchId: string): Promise<{
    id: string;
    sport: Match['sport'];
    startsAt: Date;
    playersTotal: number;
    playersIn: number;
    status: Match['status'];
    /** The current organizer (never sent). */
    organizerAuthorId: string;
  } | null>;
  getRequestOf(matchId: string, playerAuthorId: string): Promise<JoinRequest | null>;
  /** The DM's owner (`ownerAuthorId`) still organizes the match. A DM with a former organizer is read-only (both sides). */
  canReply(matchId: string, playerAuthorId: string, ownerAuthorId: string): Promise<boolean>;
  /** Of `ids`, those whose chats are due to be erased at `at` (decision 45; each module's own rule). */
  chatsDueAmong(ids: readonly string[], at: Date): Promise<string[]>;
}

/**
 * What chat shows about a ride, the rider's seat request, and whether the DM can still be written
 * in (the rides service satisfies it; the rule lives there).
 */
export interface RideSubjects {
  getSummary(rideId: string): Promise<{
    id: string;
    direction: Ride['direction'];
    destination: string;
    departAt: Date;
    seatsTotal: number;
    seatsTaken: number;
    status: Ride['status'];
    /** The current host (never sent). */
    ownerAuthorId: string;
  } | null>;
  getRequestOf(rideId: string, riderAuthorId: string): Promise<JoinRequest | null>;
  /**
   * The DM's owner (`ownerAuthorId`) is still the ride's host, and the ride is `open` or this
   * rider's request `accepted`. Applies to both sides of the DM: a DM with a former host is read-only.
   */
  canReply(rideId: string, riderAuthorId: string, ownerAuthorId: string): Promise<boolean>;
  /** Of `ids`, those whose chats are due to be erased at `at` (decision 45; each module's own rule). */
  chatsDueAmong(ids: readonly string[], at: Date): Promise<string[]>;
}

/**
 * What chat shows about a Lost & Found item (the lostfound service satisfies it). `anonymous`:
 * the replier must never learn anything about the poster.
 */
export interface LostItemSubjects {
  getSummary(itemId: string): Promise<{
    id: string;
    kind: LostItem['kind'];
    what: string;
    /** The item's photo (`/media/<id>.jpg`), or null. */
    photoUrl: string | null;
    status: LostItem['status'];
    anonymous: boolean;
  } | null>;
  /** Of `ids`, those whose chats are due to be erased at `at` (decision 45; each module's own rule). */
  chatsDueAmong(ids: readonly string[], at: Date): Promise<string[]>;
}
