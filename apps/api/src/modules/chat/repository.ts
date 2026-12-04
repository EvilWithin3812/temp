import type {
  ConversationKey,
  ConversationOverview,
  ConversationRecord,
  MessageRecord,
  NewConversation,
  NewMessage,
  SubjectKind,
} from './types';

export interface ChatRepository {
  findById(id: string): Promise<ConversationRecord | null>;
  /** The (subject, starter, owner) conversation (see `ConversationKey`). */
  findByKey(key: ConversationKey): Promise<ConversationRecord | null>;
  /** Every `kind` conversation the author started, oldest first. */
  listByStarter(starterAuthorId: string, kind: SubjectKind): Promise<ConversationRecord[]>;
  /** Creates the (subject, starter, owner) conversation, or returns the existing one (safe under races). */
  getOrCreate(c: NewConversation): Promise<ConversationRecord>;
  /**
   * Conversations the author takes part in, latest activity (last message, else creation) first.
   * Leaves out ones the author hid, unless the other person wrote after they hid it.
   */
  listOverviews(authorId: string): Promise<ConversationOverview[]>;
  getOverview(conversationId: string, authorId: string): Promise<ConversationOverview | null>;
  /** Oldest first. */
  listMessages(conversationId: string): Promise<MessageRecord[]>;
  /** Stores the message and bumps the conversation's `lastMessageAt`. */
  insertMessage(m: NewMessage): Promise<MessageRecord>;
  /**
   * Delete a chat for me: the author's list leaves it out until the other person writes after `at`.
   * Hiding again moves `at` forward.
   */
  hide(conversationId: string, authorId: string, at: Date): Promise<void>;
  /** Undo a hide. */
  unhide(conversationId: string, authorId: string): Promise<void>;
  // Chat clean-up (decision 45).
  /** The subjects of `kind` that still have DMs. */
  subjectIdsWithDms(kind: SubjectKind): Promise<string[]>;
  /** The DMs of `kind` about any of `subjectIds`. */
  conversationIdsAbout(kind: SubjectKind, subjectIds: readonly string[]): Promise<string[]>;
  /** Erases those DMs: messages, read cursors, hidden marks and the conversations themselves. */
  erase(conversationIds: readonly string[]): Promise<void>;
  /** Moves the author's read cursor forward to `at` (never backwards). */
  advanceReadCursor(conversationId: string, authorId: string, at: Date): Promise<void>;
}
