import { randomUUID } from 'node:crypto';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, MessageRecord, SubjectRef } from './types';

export function createMemoryChatRepository(): ChatRepository {
  const conversations = new Map<string, ConversationRecord>();
  const messages: MessageRecord[] = []; // insertion order = send order
  const reads = new Map<string, Date>(); // `${conversationId}:${authorId}` → last_read_at

  const copyC = (c: ConversationRecord): ConversationRecord => ({ ...c, subject: { ...c.subject } });
  const copyM = (m: MessageRecord): MessageRecord => ({ ...m });
  const activity = (c: ConversationRecord) => (c.lastMessageAt ?? c.createdAt).getTime();
  const sameSubject = (a: SubjectRef, b: SubjectRef) => a.kind === b.kind && a.id === b.id;
  const find = (subject: SubjectRef, starterAuthorId: string) => {
    for (const c of conversations.values()) {
      if (sameSubject(c.subject, subject) && c.starterAuthorId === starterAuthorId) return c;
    }
    return null;
  };

  function overview(c: ConversationRecord, authorId: string): ConversationOverview {
    const own = messages.filter((m) => m.conversationId === c.id);
    const cursor = reads.get(`${c.id}:${authorId}`);
    const last = own[own.length - 1];
    return {
      conversation: copyC(c),
      lastMessage: last ? copyM(last) : null,
      unread: own.filter((m) => m.senderAuthorId !== authorId && (!cursor || m.sentAt > cursor)).length,
    };
  }

  return {
    async findById(id) {
      const c = conversations.get(id);
      return c ? copyC(c) : null;
    },
    async findBySubjectAndStarter(subject, starterAuthorId) {
      const c = find(subject, starterAuthorId);
      return c ? copyC(c) : null;
    },
    async idsByStarter(starterAuthorId, kind) {
      const ids = new Map<string, string>();
      for (const c of conversations.values()) {
        if (c.starterAuthorId === starterAuthorId && c.subject.kind === kind) ids.set(c.subject.id, c.id);
      }
      return ids;
    },
    async getOrCreate(n) {
      const existing = find(n.subject, n.starterAuthorId);
      if (existing) return copyC(existing);
      const c: ConversationRecord = { ...n, subject: { ...n.subject }, id: randomUUID(), lastMessageAt: null };
      conversations.set(c.id, c);
      return copyC(c);
    },
    async listOverviews(authorId) {
      return [...conversations.values()]
        .filter((c) => c.starterAuthorId === authorId || c.ownerAuthorId === authorId)
        .sort((a, b) => activity(b) - activity(a))
        .map((c) => overview(c, authorId));
    },
    async getOverview(conversationId, authorId) {
      const c = conversations.get(conversationId);
      return c ? overview(c, authorId) : null;
    },
    async listMessages(conversationId) {
      return messages.filter((m) => m.conversationId === conversationId).map(copyM);
    },
    async insertMessage(n) {
      const c = conversations.get(n.conversationId);
      if (!c) throw new Error('Conversation not found');
      const m: MessageRecord = { ...n, id: randomUUID() };
      messages.push(m);
      c.lastMessageAt = n.sentAt;
      return copyM(m);
    },
    async advanceReadCursor(conversationId, authorId, at) {
      const key = `${conversationId}:${authorId}`;
      const current = reads.get(key);
      if (!current || at > current) reads.set(key, at);
    },
  };
}
