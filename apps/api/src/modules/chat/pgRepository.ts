import type { Pool } from 'pg';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, MessageRecord, SubjectKind } from './types';

interface ConversationRow {
  id: string;
  subject_kind: SubjectKind;
  listing_id: string | null;
  match_id: string | null;
  ride_id: string | null;
  lost_item_id: string | null;
  starter_author_id: string;
  owner_author_id: string;
  created_at: Date;
  last_message_at: Date | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_author_id: string;
  text: string;
  sent_at: Date;
}

interface OverviewRow extends ConversationRow {
  lm_id: string | null;
  lm_sender_author_id: string | null;
  lm_text: string | null;
  lm_sent_at: Date | null;
  unread: string; // count() comes back as a bigint string
}

const C_COLUMNS =
  'c.id, c.subject_kind, c.listing_id, c.match_id, c.ride_id, c.lost_item_id, c.starter_author_id, c.owner_author_id, c.created_at, c.last_message_at';

/** The subject's id column. Exactly one of listing_id / match_id / ride_id / lost_item_id is set, matching subject_kind. */
const SUBJECT_COLUMN: Record<SubjectKind, 'listing_id' | 'match_id' | 'ride_id' | 'lost_item_id'> = {
  listing: 'listing_id',
  match: 'match_id',
  ride: 'ride_id',
  lost: 'lost_item_id',
};
const M_COLUMNS = 'id, conversation_id, sender_author_id, text, sent_at';

/**
 * Each kind's partial unique index (migrations 003, 004, 005, 018, 019): one DM per (subject,
 * starter), and for rides and matches per (subject, starter, owner), since a ride's host and a
 * match's organizer can change.
 */
const CONFLICT_TARGET: Record<SubjectKind, string> = {
  listing: '(listing_id, starter_author_id) WHERE listing_id IS NOT NULL',
  match: '(match_id, starter_author_id, owner_author_id) WHERE match_id IS NOT NULL',
  ride: '(ride_id, starter_author_id, owner_author_id) WHERE ride_id IS NOT NULL',
  lost: '(lost_item_id, starter_author_id) WHERE lost_item_id IS NOT NULL',
};

/** Conversations with their last message and the unread count for author $1. */
const OVERVIEW_SQL = `
  SELECT ${C_COLUMNS},
         lm.id AS lm_id, lm.sender_author_id AS lm_sender_author_id, lm.text AS lm_text, lm.sent_at AS lm_sent_at,
         (SELECT count(*) FROM content.dm_messages m
            WHERE m.conversation_id = c.id
              AND m.sender_author_id <> $1
              AND m.sent_at > GREATEST(COALESCE(r.last_read_at, '-infinity'::timestamptz),
                                       COALESCE(h.hidden_at, '-infinity'::timestamptz))) AS unread
  FROM content.dm_conversations c
  LEFT JOIN content.dm_reads r ON r.conversation_id = c.id AND r.author_id = $1
  LEFT JOIN content.dm_hidden h ON h.conversation_id = c.id AND h.author_id = $1
  LEFT JOIN LATERAL (
    SELECT id, sender_author_id, text, sent_at FROM content.dm_messages
    WHERE conversation_id = c.id
    ORDER BY sent_at DESC, id DESC
    LIMIT 1
  ) lm ON true`;

function toConversation(r: ConversationRow): ConversationRecord {
  const subjectId = r[SUBJECT_COLUMN[r.subject_kind]];
  if (!subjectId) throw new Error('Conversation row has no subject id');
  return {
    id: r.id,
    subject: { kind: r.subject_kind, id: subjectId },
    starterAuthorId: r.starter_author_id,
    ownerAuthorId: r.owner_author_id,
    createdAt: r.created_at,
    lastMessageAt: r.last_message_at,
  };
}

function toMessage(r: MessageRow): MessageRecord {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderAuthorId: r.sender_author_id,
    text: r.text,
    sentAt: r.sent_at,
  };
}

function toOverview(r: OverviewRow): ConversationOverview {
  const lastMessage =
    r.lm_id && r.lm_sender_author_id && r.lm_text !== null && r.lm_sent_at
      ? { id: r.lm_id, conversationId: r.id, senderAuthorId: r.lm_sender_author_id, text: r.lm_text, sentAt: r.lm_sent_at }
      : null;
  return { conversation: toConversation(r), lastMessage, unread: Number(r.unread) };
}

/** Connected as `circle_content`. */
export function createPgChatRepository(pool: Pool): ChatRepository {
  const repo: ChatRepository = {
    async findById(id) {
      const { rows } = await pool.query<ConversationRow>(`SELECT ${C_COLUMNS} FROM content.dm_conversations c WHERE c.id = $1`, [id]);
      return rows[0] ? toConversation(rows[0]) : null;
    },
    async findByKey({ subject, starterAuthorId, ownerAuthorId }) {
      const col = SUBJECT_COLUMN[subject.kind];
      const { rows } = await pool.query<ConversationRow>(
        `SELECT ${C_COLUMNS} FROM content.dm_conversations c
         WHERE c.subject_kind = $1 AND c.${col} = $2 AND c.starter_author_id = $3 AND c.owner_author_id = $4`,
        [subject.kind, subject.id, starterAuthorId, ownerAuthorId],
      );
      return rows[0] ? toConversation(rows[0]) : null;
    },
    async listByStarter(starterAuthorId, kind) {
      const { rows } = await pool.query<ConversationRow>(
        `SELECT ${C_COLUMNS} FROM content.dm_conversations c
         WHERE c.starter_author_id = $1 AND c.subject_kind = $2
         ORDER BY c.created_at, c.id`,
        [starterAuthorId, kind],
      );
      return rows.map(toConversation);
    },
    async getOrCreate(n) {
      const col = SUBJECT_COLUMN[n.subject.kind];
      // ON CONFLICT DO NOTHING returns no row when it already existed; then read it back.
      // The conflict target names the partial unique index for this subject kind.
      const inserted = await pool.query<ConversationRow>(
        `INSERT INTO content.dm_conversations AS c (subject_kind, ${col}, starter_author_id, owner_author_id, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT ${CONFLICT_TARGET[n.subject.kind]} DO NOTHING
         RETURNING ${C_COLUMNS}`,
        [n.subject.kind, n.subject.id, n.starterAuthorId, n.ownerAuthorId, n.createdAt],
      );
      if (inserted.rows[0]) return toConversation(inserted.rows[0]);
      const existing = await repo.findByKey(n);
      if (!existing) throw new Error('Conversation get-or-create found no row');
      return existing;
    },
    async listOverviews(authorId) {
      const { rows } = await pool.query<OverviewRow>(
        `${OVERVIEW_SQL}
         WHERE (c.starter_author_id = $1 OR c.owner_author_id = $1)
           AND NOT EXISTS (
             SELECT 1 FROM content.dm_hidden h
             WHERE h.conversation_id = c.id AND h.author_id = $1
               AND NOT EXISTS (
                 SELECT 1 FROM content.dm_messages m
                 WHERE m.conversation_id = c.id AND m.sender_author_id <> $1 AND m.sent_at > h.hidden_at
               )
           )
         ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id`,
        [authorId],
      );
      return rows.map(toOverview);
    },
    async subjectIdsWithDms(kind) {
      const col = SUBJECT_COLUMN[kind];
      const { rows } = await pool.query<{ id: string }>(
        `SELECT DISTINCT ${col} AS id FROM content.dm_conversations WHERE subject_kind = $1 AND ${col} IS NOT NULL`,
        [kind],
      );
      return rows.map((r) => r.id);
    },
    async conversationIdsAbout(kind, subjectIds) {
      if (subjectIds.length === 0) return [];
      const col = SUBJECT_COLUMN[kind];
      const { rows } = await pool.query<{ id: string }>(
        `SELECT id FROM content.dm_conversations WHERE subject_kind = $1 AND ${col} = ANY($2::uuid[])`,
        [kind, subjectIds],
      );
      return rows.map((r) => r.id);
    },
    async erase(conversationIds) {
      if (conversationIds.length === 0) return;
      // One transaction, the conversations locked first: a message or bell item written meanwhile
      // waits for the erase (then fails on the missing conversation) instead of breaking it halfway.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT id FROM content.dm_conversations WHERE id = ANY($1::uuid[]) FOR UPDATE', [conversationIds]);
        for (const table of ['dm_hidden', 'dm_reads', 'dm_messages']) {
          await client.query(`DELETE FROM content.${table} WHERE conversation_id = ANY($1::uuid[])`, [conversationIds]);
        }
        await client.query('DELETE FROM content.dm_conversations WHERE id = ANY($1::uuid[])', [conversationIds]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async hide(conversationId, authorId, at) {
      // Ordered by the database, not by app clocks (each Lambda has its own): with the
      // conversation locked, the hide comes after every message already stored, so none of those
      // brings the chat back; a message sent after it waits for the lock (see insertMessage).
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO content.dm_hidden (conversation_id, author_id, hidden_at)
           SELECT c.id, $2, GREATEST($3::timestamptz, COALESCE(c.last_message_at, $3::timestamptz))
           FROM (SELECT id, last_message_at FROM content.dm_conversations WHERE id = $1 FOR UPDATE) c
           ON CONFLICT (conversation_id, author_id) DO UPDATE SET hidden_at = EXCLUDED.hidden_at`,
          [conversationId, authorId, at],
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async unhide(conversationId, authorId) {
      await pool.query('DELETE FROM content.dm_hidden WHERE conversation_id = $1 AND author_id = $2', [conversationId, authorId]);
    },
    async getOverview(conversationId, authorId) {
      const { rows } = await pool.query<OverviewRow>(`${OVERVIEW_SQL} WHERE c.id = $2`, [authorId, conversationId]);
      return rows[0] ? toOverview(rows[0]) : null;
    },
    async listMessages(conversationId) {
      const { rows } = await pool.query<MessageRow>(
        `SELECT ${M_COLUMNS} FROM content.dm_messages WHERE conversation_id = $1 ORDER BY sent_at, id`,
        [conversationId],
      );
      return rows.map(toMessage);
    },
    async insertMessage(n) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // The conversation locked first (as in hide): a message stored after a hide is dated after
        // it, whatever this Lambda's clock says, so it always brings the chat back.
        const { rows } = await client.query<MessageRow>(
          `WITH c AS (SELECT id FROM content.dm_conversations WHERE id = $1 FOR UPDATE)
           INSERT INTO content.dm_messages (conversation_id, sender_author_id, text, sent_at)
           SELECT c.id, $2, $3, GREATEST(
             $4::timestamptz,
             (SELECT MAX(h.hidden_at) FROM content.dm_hidden h WHERE h.conversation_id = $1) + interval '1 millisecond'
           )
           FROM c
           RETURNING ${M_COLUMNS}`,
          [n.conversationId, n.senderAuthorId, n.text, n.sentAt],
        );
        const sentAt = rows[0]?.sent_at ?? n.sentAt;
        await client.query(
          `UPDATE content.dm_conversations
           SET last_message_at = GREATEST(COALESCE(last_message_at, $2), $2)
           WHERE id = $1`,
          [n.conversationId, sentAt],
        );
        await client.query('COMMIT');
        const row = rows[0];
        if (!row) throw new Error('Message insert returned no row');
        return toMessage(row);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async advanceReadCursor(conversationId, authorId, at) {
      await pool.query(
        `INSERT INTO content.dm_reads AS r (conversation_id, author_id, last_read_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (conversation_id, author_id)
         DO UPDATE SET last_read_at = GREATEST(r.last_read_at, EXCLUDED.last_read_at)`,
        [conversationId, authorId, at],
      );
    },
  };
  return repo;
}
