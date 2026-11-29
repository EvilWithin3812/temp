import type { JoinRequest, Listing, Match } from '@circle/shared';

/** What a DM is about. One conversation per (subject, starter). */
export type SubjectKind = 'listing' | 'match';
export interface SubjectRef {
  kind: SubjectKind;
  id: string;
}

/**
 * One DM. The starter (buyer / player) opened it with the owner (seller / organizer).
 * Account ids never leave the server.
 */
export interface ConversationRecord {
  id: string;
  subject: SubjectRef;
  starterAccountId: string;
  ownerAccountId: string;
  createdAt: Date;
  lastMessageAt: Date | null;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  senderAccountId: string;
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

export interface NewConversation {
  subject: SubjectRef;
  starterAccountId: string;
  ownerAccountId: string;
  createdAt: Date;
}

export interface NewMessage {
  conversationId: string;
  senderAccountId: string;
  text: string;
  sentAt: Date;
}

// ── Ports: what chat needs from the modules that own the subjects. ──
// Chat defines them (and imports nothing from market or sports), so the dependency points one
// way: market and sports use chat's `DmDirectory`; the container hands their services to chat.

/** What chat shows about a listing (market's `getSummary` satisfies it). */
export interface ListingSubjects {
  getSummary(listingId: string): Promise<{
    id: string;
    title: string;
    pricePaise: number;
    status: Listing['status'];
  } | null>;
}

/** What chat shows about a match, and the player's request (sports' service satisfies it). */
export interface MatchSubjects {
  getSummary(matchId: string): Promise<{
    id: string;
    sport: Match['sport'];
    startsAt: Date;
    playersTotal: number;
    playersIn: number;
    status: Match['status'];
  } | null>;
  getRequestOf(matchId: string, playerAccountId: string): Promise<JoinRequest | null>;
}
