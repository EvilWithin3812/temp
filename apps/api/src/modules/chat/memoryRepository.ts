import { randomUUID } from 'node:crypto';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, MessageRecord, SubjectRef } from './types';

export function createMemoryChatRepository(): ChatRepository {
  const conversations = new Map<string, ConversationRecord>();
  const messages: MessageRecord[] = []; // insertion order = send order
  const reads = new Map<string, Date>(); // `${conversationId}:${accountId}` → last_read_at

  const copyC = (c: ConversationRecord): ConversationRecord => ({ ...c, subject: { ...c.subject } });
  const sameSubject = (a: SubjectRef, b: SubjectRef) => a.kind === b.kind && a.id === b.id;
  const find = (subject: SubjectRef, starterAccountId: string) => {
    for (const c of conversations.values()) {
      if (sameSubject(c.subject, subject) && c.starterAccountId === starterAccountId) return c;
    }
    return null;
  };
  const copyM = (m: MessageRecord): MessageRecord => ({ ...m });
  const activity = (c: ConversationRecord) => (c.lastMessageAt ?? c.createdAt).getTime();

  function overview(c: ConversationRecord, accountId: string): ConversationOverview {
    const own = messages.filter((m) => m.conversationId === c.id);
    const cursor = reads.get(`${c.id}:${accountId}`);
    const last = own[own.length - 1];
    return {
      conversation: copyC(c),
      lastMessage: last ? copyM(last) : null,
      unread: own.filter((m) => m.senderAccountId !== accountId && (!cursor || m.sentAt > cursor)).length,
    };
  }

  return {
    async findById(id) {
      const c = conversations.get(id);
      return c ? copyC(c) : null;
    },
    async findBySubjectAndStarter(subject, starterAccountId) {
      const c = find(subject, starterAccountId);
      return c ? copyC(c) : null;
    },
    async idsByStarter(starterAccountId, kind) {
      const ids = new Map<string, string>();
      for (const c of conversations.values()) {
        if (c.starterAccountId === starterAccountId && c.subject.kind === kind) ids.set(c.subject.id, c.id);
      }
      return ids;
    },
    async getOrCreate(n) {
      const existing = find(n.subject, n.starterAccountId);
      if (existing) return copyC(existing);
      const c: ConversationRecord = { ...n, subject: { ...n.subject }, id: randomUUID(), lastMessageAt: null };
      conversations.set(c.id, c);
      return copyC(c);
    },
    async listOverviews(accountId) {
      return [...conversations.values()]
        .filter((c) => c.starterAccountId === accountId || c.ownerAccountId === accountId)
        .sort((a, b) => activity(b) - activity(a))
        .map((c) => overview(c, accountId));
    },
    async getOverview(conversationId, accountId) {
      const c = conversations.get(conversationId);
      return c ? overview(c, accountId) : null;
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
    async advanceReadCursor(conversationId, accountId, at) {
      const key = `${conversationId}:${accountId}`;
      const current = reads.get(key);
      if (!current || at > current) reads.set(key, at);
    },
  };
}
