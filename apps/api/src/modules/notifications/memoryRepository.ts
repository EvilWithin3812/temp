import { randomUUID } from 'node:crypto';
import type { NotificationsRepository } from './repository';
import type { NotificationRecord } from './types';

export function createMemoryNotificationsRepository(): NotificationsRepository {
  const rows: NotificationRecord[] = [];
  const copy = (r: NotificationRecord): NotificationRecord => ({ ...r });

  return {
    async insert(n) {
      rows.push({ ...n, id: randomUUID(), readAt: null });
    },
    async insertPollEnded(recipientAuthorId, ended) {
      for (const { postId, endedAt } of ended) {
        const exists = rows.some(
          (r) => r.recipientAuthorId === recipientAuthorId && r.kind === 'poll_ended' && r.postId === postId,
        );
        if (!exists) {
          rows.push({ id: randomUUID(), recipientAuthorId, kind: 'poll_ended', postId, replyId: null, createdAt: endedAt, readAt: null });
        }
      }
    },
    async listFor(recipientAuthorId, limit) {
      return rows
        .filter((r) => r.recipientAuthorId === recipientAuthorId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
        .slice(0, limit)
        .map(copy);
    },
    async markAllRead(recipientAuthorId, at) {
      for (const r of rows) {
        if (r.recipientAuthorId === recipientAuthorId && r.readAt === null) r.readAt = at;
      }
    },
  };
}
