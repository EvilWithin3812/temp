import type { Db } from '../../db/transaction';
import type { NotificationsRepository } from './repository';
import type { NotificationRecord } from './types';

interface NotificationRow {
  id: string;
  recipient_author_id: string;
  kind: NotificationRecord['kind'];
  post_id: string;
  reply_id: string | null;
  created_at: Date;
  read_at: Date | null;
}

function toRecord(r: NotificationRow): NotificationRecord {
  return {
    id: r.id,
    recipientAuthorId: r.recipient_author_id,
    kind: r.kind,
    postId: r.post_id,
    replyId: r.reply_id,
    createdAt: r.created_at,
    readAt: r.read_at,
  };
}

/** Connected as `circle_content`. */
export function createPgNotificationsRepository(db: Db): NotificationsRepository {
  return {
    async insert(n) {
      await db.query(
        `INSERT INTO content.notifications (recipient_author_id, kind, post_id, reply_id, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [n.recipientAuthorId, n.kind, n.postId, n.replyId, n.createdAt],
      );
    },
    async insertPollEnded(recipientAuthorId, ended) {
      if (ended.length === 0) return;
      // The partial unique index makes this once per (recipient, post), even when two lists race.
      await db.query(
        `INSERT INTO content.notifications (recipient_author_id, kind, post_id, created_at)
         SELECT $1, 'poll_ended', e.post_id, e.ended_at FROM unnest($2::uuid[], $3::timestamptz[]) AS e (post_id, ended_at)
         ON CONFLICT (recipient_author_id, kind, post_id) WHERE kind = 'poll_ended' DO NOTHING`,
        [recipientAuthorId, ended.map((e) => e.postId), ended.map((e) => e.endedAt)],
      );
    },
    async listFor(recipientAuthorId, limit) {
      const { rows } = await db.query<NotificationRow>(
        `SELECT id, recipient_author_id, kind, post_id, reply_id, created_at, read_at FROM content.notifications
         WHERE recipient_author_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
        [recipientAuthorId, limit],
      );
      return rows.map(toRecord);
    },
    async markAllRead(recipientAuthorId, at) {
      await db.query(
        'UPDATE content.notifications SET read_at = $2 WHERE recipient_author_id = $1 AND read_at IS NULL',
        [recipientAuthorId, at],
      );
    },
  };
}
