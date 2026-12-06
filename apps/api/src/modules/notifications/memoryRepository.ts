import { randomUUID } from 'node:crypto';
import type { NotificationSettings } from '@circle/shared';
import type { NotificationsRepository } from './repository';
import type { NotificationRecord } from './types';

export function createMemoryNotificationsRepository(): NotificationsRepository {
  let rows: NotificationRecord[] = [];
  const settings = new Map<string, Partial<NotificationSettings>>();
  const copy = (r: NotificationRecord): NotificationRecord => ({ ...r });

  return {
    async insert(n) {
      rows.push({ ...n, id: randomUUID(), readAt: null, messageCount: 1 });
    },
    async upsertMessage(n) {
      const unread = rows.find(
        (r) =>
          r.recipientAuthorId === n.recipientAuthorId &&
          r.kind === n.kind &&
          r.readAt === null &&
          r.conversationId === n.conversationId &&
          r.rideId === n.rideId &&
          r.matchId === n.matchId,
      );
      if (!unread) {
        rows.push({ ...n, id: randomUUID(), readAt: null, messageCount: 1 });
        return;
      }
      unread.messageCount += 1;
      if (n.createdAt > unread.createdAt) unread.createdAt = n.createdAt;
    },
    async insertPollEnded(recipientAuthorId, ended) {
      for (const { postId, endedAt } of ended) {
        const exists = rows.some(
          (r) => r.recipientAuthorId === recipientAuthorId && r.kind === 'poll_ended' && r.postId === postId,
        );
        if (!exists) {
          rows.push({
            id: randomUUID(),
            recipientAuthorId,
            kind: 'poll_ended',
            postId,
            replyId: null,
            conversationId: null,
            rideId: null,
            matchId: null,
            messageCount: 1,
            title: null,
            body: null,
            createdAt: endedAt,
            readAt: null,
          });
        }
      }
    },
    async listFor(recipientAuthorId, since, limit) {
      return rows
        .filter((r) => r.recipientAuthorId === recipientAuthorId && r.createdAt > since)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
        .slice(0, limit)
        .map(copy);
    },
    async markAllRead(recipientAuthorId, at) {
      for (const r of rows) {
        if (r.recipientAuthorId === recipientAuthorId && r.readAt === null) r.readAt = at;
      }
    },
    async markConversationRead(recipientAuthorId, conversationId, at) {
      for (const r of rows) {
        if (r.recipientAuthorId === recipientAuthorId && r.conversationId === conversationId && r.readAt === null) r.readAt = at;
      }
    },
    async deleteExpiredFor(recipientAuthorId, cutoff) {
      rows = rows.filter((r) => r.recipientAuthorId !== recipientAuthorId || r.createdAt > cutoff);
    },
    async deleteAboutConversations(conversationIds) {
      const gone = new Set(conversationIds);
      rows = rows.filter((r) => r.conversationId === null || !gone.has(r.conversationId));
    },
    async deleteGroupChatItemsFor(recipientAuthorId, group) {
      rows = rows.filter(
        (r) =>
          r.recipientAuthorId !== recipientAuthorId ||
          (group.kind === 'ride' ? r.rideId !== group.rideId : r.matchId !== group.matchId),
      );
    },
    async deleteAboutGroupChats(rideIds, matchIds) {
      const rides = new Set(rideIds);
      const matches = new Set(matchIds);
      rows = rows.filter((r) => !(r.rideId !== null && rides.has(r.rideId)) && !(r.matchId !== null && matches.has(r.matchId)));
    },
    async deleteExpired(cutoff) {
      rows = rows.filter((r) => r.createdAt > cutoff);
    },
    async findSettings(authorId) {
      const s = settings.get(authorId);
      return s ? { ...s } : null;
    },
    async mergeSettings(authorId, patch) {
      settings.set(authorId, { ...settings.get(authorId), ...patch });
    },
  };
}
