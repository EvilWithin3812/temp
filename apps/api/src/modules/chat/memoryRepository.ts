import { randomUUID } from 'node:crypto';
import type { ChatRepository } from './repository';
import type { ConversationKey, ConversationOverview, ConversationRecord, MessageRecord, SubjectRef } from './types';

export function createMemoryChatRepository(): ChatRepository {
  const conversations = new Map<string, ConversationRecord>();
  let messages: MessageRecord[] = []; // insertion order = send order
  const reads = new Map<string, Date>(); // `${conversationId}:${authorId}` → last_read_at
  const hidden = new Map<string, Date>(); // `${conversationId}:${authorId}` → hidden_at

  const copyC = (c: ConversationRecord): ConversationRecord => ({ ...c, subject: { ...c.subject } });
  const copyM = (m: MessageRecord): MessageRecord => ({ ...m });
  const activity = (c: ConversationRecord) => (c.lastMessageAt ?? c.createdAt).getTime();
  const sameSubject = (a: SubjectRef, b: SubjectRef) => a.kind === b.kind && a.id === b.id;
  const find = ({ subject, starterAuthorId, ownerAuthorId }: ConversationKey) => {
    for (const c of conversations.values()) {
      if (sameSubject(c.subject, subject) && c.starterAuthorId === starterAuthorId && c.ownerAuthorId === ownerAuthorId) return c;
    }
    return null;
  };

  function overview(c: ConversationRecord, authorId: string): ConversationOverview {
    const own = messages.filter((m) => m.conversationId === c.id);
    const cursor = reads.get(`${c.id}:${authorId}`);
    const hiddenAt = hidden.get(`${c.id}:${authorId}`);
    const last = own[own.length - 1];
    return {
      conversation: copyC(c),
      lastMessage: last ? copyM(last) : null,
      // Messages from before I deleted the chat count as read while it stays deleted.
      unread: own.filter((m) => m.senderAuthorId !== authorId && (!cursor || m.sentAt > cursor) && (!hiddenAt || m.sentAt > hiddenAt)).length,
    };
  }

  return {
    async findById(id) {
      const c = conversations.get(id);
      return c ? copyC(c) : null;
    },
    async findByKey(key) {
      const c = find(key);
      return c ? copyC(c) : null;
    },
    async listByStarter(starterAuthorId, kind) {
      // Map order = creation order, so oldest first.
      return [...conversations.values()].filter((c) => c.starterAuthorId === starterAuthorId && c.subject.kind === kind).map(copyC);
    },
    async getOrCreate(n) {
      const existing = find(n);
      if (existing) return copyC(existing);
      const c: ConversationRecord = { ...n, subject: { ...n.subject }, id: randomUUID(), lastMessageAt: null };
      conversations.set(c.id, c);
      return copyC(c);
    },
    async listOverviews(authorId) {
      const shown = (c: ConversationRecord) => {
        const at = hidden.get(`${c.id}:${authorId}`);
        return !at || messages.some((m) => m.conversationId === c.id && m.senderAuthorId !== authorId && m.sentAt > at);
      };
      return [...conversations.values()]
        .filter((c) => (c.starterAuthorId === authorId || c.ownerAuthorId === authorId) && shown(c))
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
      // Dated after any hide already stored, like the Postgres repository (see its insertMessage).
      const hides = [...hidden].filter(([key]) => key.startsWith(`${n.conversationId}:`)).map(([, at]) => at.getTime() + 1);
      const sentAt = new Date(Math.max(n.sentAt.getTime(), ...hides));
      const m: MessageRecord = { ...n, sentAt, id: randomUUID() };
      messages.push(m);
      c.lastMessageAt = !c.lastMessageAt || sentAt > c.lastMessageAt ? sentAt : c.lastMessageAt;
      return copyM(m);
    },
    async subjectIdsWithDms(kind) {
      return [...new Set([...conversations.values()].filter((c) => c.subject.kind === kind).map((c) => c.subject.id))];
    },
    async conversationIdsAbout(kind, subjectIds) {
      const wanted = new Set(subjectIds);
      return [...conversations.values()].filter((c) => c.subject.kind === kind && wanted.has(c.subject.id)).map((c) => c.id);
    },
    async erase(conversationIds) {
      const gone = new Set(conversationIds);
      for (const id of gone) conversations.delete(id);
      messages = messages.filter((m) => !gone.has(m.conversationId));
      for (const map of [reads, hidden]) for (const key of [...map.keys()]) if (gone.has(key.split(':')[0]!)) map.delete(key);
    },
    async hide(conversationId, authorId, at) {
      // After every message already stored, like the Postgres repository (see its hide).
      const last = conversations.get(conversationId)?.lastMessageAt;
      hidden.set(`${conversationId}:${authorId}`, last && last > at ? last : at);
    },
    async unhide(conversationId, authorId) {
      hidden.delete(`${conversationId}:${authorId}`);
    },
    async advanceReadCursor(conversationId, authorId, at) {
      const key = `${conversationId}:${authorId}`;
      const current = reads.get(key);
      if (!current || at > current) reads.set(key, at);
    },
  };
}
