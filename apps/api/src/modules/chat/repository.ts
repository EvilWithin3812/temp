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
  findBySubjectAndStarter(subject: SubjectRef, starterAuthorId: string): Promise<ConversationRecord | null>;
  /** subject id → conversation id, for every `kind` conversation the author started. */
  idsByStarter(starterAuthorId: string, kind: SubjectKind): Promise<Map<string, string>>;
  /** Creates the (subject, starter) conversation, or returns the existing one (safe under races). */
  getOrCreate(c: NewConversation): Promise<ConversationRecord>;
  /** Conversations the author takes part in, latest activity (last message, else creation) first. */
  listOverviews(authorId: string): Promise<ConversationOverview[]>;
  getOverview(conversationId: string, authorId: string): Promise<ConversationOverview | null>;
  /** Oldest first. */
  listMessages(conversationId: string): Promise<MessageRecord[]>;
  /** Stores the message and bumps the conversation's `lastMessageAt`. */
  insertMessage(m: NewMessage): Promise<MessageRecord>;
  /** Moves the author's read cursor forward to `at` (never backwards). */
  advanceReadCursor(conversationId: string, authorId: string, at: Date): Promise<void>;
}
