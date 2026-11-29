import { randomUUID } from 'node:crypto';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, MessageRecord } from './types';

export function createMemoryChatRepository(): ChatRepository {
  const conversations = new Map<string, ConversationRecord>();
  const messages: MessageRecord[] = []; // insertion order = send order
  const reads = new Map<string, Date>(); // `${conversationId}:${authorId}` → last_read_at

  const copyC = (c: ConversationRecord): ConversationRecord => ({ ...c });
  const copyM = (m: MessageRecord): MessageRecord => ({ ...m });
  const activity = (c: ConversationRecord) => (c.lastMessageAt ?? c.createdAt).getTime();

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
    async findByListingAndBuyer(listingId, buyerAuthorId) {
      for (const c of conversations.values()) {
        if (c.listingId === listingId && c.buyerAuthorId === buyerAuthorId) return copyC(c);
      }
      return null;
    },
    async getOrCreate(n) {
      for (const c of conversations.values()) {
        if (c.listingId === n.listingId && c.buyerAuthorId === n.buyerAuthorId) return copyC(c);
      }
      const c: ConversationRecord = { ...n, id: randomUUID(), lastMessageAt: null };
      conversations.set(c.id, c);
      return copyC(c);
    },
    async listOverviews(authorId) {
      return [...conversations.values()]
        .filter((c) => c.buyerAuthorId === authorId || c.sellerAuthorId === authorId)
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
