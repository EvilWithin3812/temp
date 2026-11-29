import type {
  ConversationOverview,
  ConversationRecord,
  MessageRecord,
  NewConversation,
  NewMessage,
  SubjectKind,
  SubjectRef,
} from './types';

export interface ChatRepository {
  findById(id: string): Promise<ConversationRecord | null>;
  findBySubjectAndStarter(subject: SubjectRef, starterAccountId: string): Promise<ConversationRecord | null>;
  /** subject id → conversation id, for every `kind` conversation the account started. */
  idsByStarter(starterAccountId: string, kind: SubjectKind): Promise<Map<string, string>>;
  /** Creates the (subject, starter) conversation, or returns the existing one (safe under races). */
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
