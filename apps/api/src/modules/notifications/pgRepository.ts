import type { Db } from '../../db/transaction';
import type { NotificationsRepository } from './repository';
import type { NewNotification, NotificationRecord } from './types';

interface NotificationRow {
  id: string;
  recipient_author_id: string;
  kind: NotificationRecord['kind'];
  post_id: string | null;
  reply_id: string | null;
  conversation_id: string | null;
  ride_id: string | null;
  match_id: string | null;
  message_count: number;
  title: string | null;
  body: string | null;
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
    conversationId: r.conversation_id,
    rideId: r.ride_id,
    matchId: r.match_id,
    messageCount: r.message_count,
    title: r.title,
    body: r.body,
    createdAt: r.created_at,
    readAt: r.read_at,
  };
}

const COLUMNS = 'recipient_author_id, kind, post_id, reply_id, conversation_id, ride_id, match_id, title, body, created_at';
const values = (n: NewNotification) => [
  n.recipientAuthorId, n.kind, n.postId, n.replyId, n.conversationId, n.rideId, n.matchId, n.title, n.body, n.createdAt,
];

/** Connected as `circle_content`. */
export function createPgNotificationsRepository(db: Db): NotificationsRepository {
  return {
    async insert(n) {
      await db.query(`INSERT INTO content.notifications (${COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, values(n));
    },
    async upsertMessage(n) {
      // The partial unique index of this chat's kind (migration 020): one unread message item per chat.
      const target =
        n.conversationId !== null
          ? `(recipient_author_id, conversation_id) WHERE kind = 'dm_message' AND read_at IS NULL`
          : n.rideId !== null
            ? `(recipient_author_id, ride_id) WHERE kind = 'group_message' AND read_at IS NULL AND ride_id IS NOT NULL`
            : `(recipient_author_id, match_id) WHERE kind = 'group_message' AND read_at IS NULL AND match_id IS NOT NULL`;
      await db.query(
        `INSERT INTO content.notifications AS n (${COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT ${target}
         DO UPDATE SET message_count = n.message_count + 1, created_at = GREATEST(n.created_at, EXCLUDED.created_at)`,
        values(n),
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
    async listFor(recipientAuthorId, since, limit) {
      const { rows } = await db.query<NotificationRow>(
        `SELECT id, recipient_author_id, kind, post_id, reply_id, conversation_id, ride_id, match_id, message_count, title, body, created_at, read_at
         FROM content.notifications
         WHERE recipient_author_id = $1 AND created_at > $2 ORDER BY created_at DESC, id DESC LIMIT $3`,
        [recipientAuthorId, since, limit],
      );
      return rows.map(toRecord);
    },
    async markAllRead(recipientAuthorId, at) {
      await db.query(
        'UPDATE content.notifications SET read_at = $2 WHERE recipient_author_id = $1 AND read_at IS NULL',
        [recipientAuthorId, at],
      );
    },
    async markConversationRead(recipientAuthorId, conversationId, at) {
      await db.query(
        `UPDATE content.notifications SET read_at = $3
         WHERE recipient_author_id = $1 AND conversation_id = $2 AND read_at IS NULL`,
        [recipientAuthorId, conversationId, at],
      );
    },
    async deleteExpiredFor(recipientAuthorId, cutoff) {
      await db.query('DELETE FROM content.notifications WHERE recipient_author_id = $1 AND created_at <= $2', [
        recipientAuthorId,
        cutoff,
      ]);
    },
    async deleteAboutConversations(conversationIds) {
      if (conversationIds.length === 0) return;
      await db.query('DELETE FROM content.notifications WHERE conversation_id = ANY($1::uuid[])', [conversationIds]);
    },
    async deleteGroupChatItemsFor(recipientAuthorId, group) {
      const column = group.kind === 'ride' ? 'ride_id' : 'match_id';
      const id = group.kind === 'ride' ? group.rideId : group.matchId;
      await db.query(`DELETE FROM content.notifications WHERE recipient_author_id = $1 AND ${column} = $2`, [recipientAuthorId, id]);
    },
    async deleteAboutGroupChats(rideIds, matchIds) {
      if (rideIds.length === 0 && matchIds.length === 0) return;
      await db.query('DELETE FROM content.notifications WHERE ride_id = ANY($1::uuid[]) OR match_id = ANY($2::uuid[])', [rideIds, matchIds]);
    },
    async deleteExpired(cutoff) {
      await db.query('DELETE FROM content.notifications WHERE created_at <= $1', [cutoff]);
    },
    async findSettings(authorId) {
      const { rows } = await db.query<{ settings: Record<string, unknown> }>(
        'SELECT settings FROM content.notification_settings WHERE author_id = $1',
        [authorId],
      );
      return rows[0]?.settings ?? null;
    },
    async mergeSettings(authorId, patch, at) {
      // `||` merges the changed switches into the stored ones in one statement (no lost updates).
      await db.query(
        `INSERT INTO content.notification_settings (author_id, settings, updated_at) VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (author_id) DO UPDATE
           SET settings = content.notification_settings.settings || EXCLUDED.settings, updated_at = EXCLUDED.updated_at`,
        [authorId, JSON.stringify(patch), at],
      );
    },
  };
}
