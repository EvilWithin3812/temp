import type {
  ConversationOverview,
  ConversationRecord,
  MessageRecord,
  NewConversation,
  NewMessage,
} from './types';

export interface ChatRepository {
  findById(id: string): Promise<ConversationRecord | null>;
  findByListingAndBuyer(listingId: string, buyerAccountId: string): Promise<ConversationRecord | null>;
  /** Creates the (listing, buyer) conversation, or returns the existing one (safe under races). */
  getOrCreate(c: NewConversation): Promise<ConversationRecord>;
  /** Conversations the account takes part in, latest activity (last message, else creation) first. */
  listOverviews(accountId: string): Promise<ConversationOverview[]>;
  getOverview(conversationId: string, accountId: string): Promise<ConversationOverview | null>;
  /** Oldest first. */
  listMessages(conversationId: string): Promise<MessageRecord[]>;
  /** Stores the message and bumps the conversation's `lastMessageAt`. */
  insertMessage(m: NewMessage): Promise<MessageRecord>;
  /** Moves the account's read cursor forward to `at` (never backwards). */
  advanceReadCursor(conversationId: string, accountId: string, at: Date): Promise<void>;
}
