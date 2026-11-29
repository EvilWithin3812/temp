import type { Pool } from 'pg';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, MessageRecord } from './types';

interface ConversationRow {
  id: string;
  listing_id: string;
  buyer_author_id: string;
  seller_author_id: string;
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

const C_COLUMNS = 'c.id, c.listing_id, c.buyer_author_id, c.seller_author_id, c.created_at, c.last_message_at';
const M_COLUMNS = 'id, conversation_id, sender_author_id, text, sent_at';

/** Conversations with their last message and the unread count for author $1. */
const OVERVIEW_SQL = `
  SELECT ${C_COLUMNS},
         lm.id AS lm_id, lm.sender_author_id AS lm_sender_author_id, lm.text AS lm_text, lm.sent_at AS lm_sent_at,
         (SELECT count(*) FROM content.dm_messages m
            WHERE m.conversation_id = c.id
              AND m.sender_author_id <> $1
              AND m.sent_at > COALESCE(r.last_read_at, '-infinity'::timestamptz)) AS unread
  FROM content.dm_conversations c
  LEFT JOIN content.dm_reads r ON r.conversation_id = c.id AND r.author_id = $1
  LEFT JOIN LATERAL (
    SELECT id, sender_author_id, text, sent_at FROM content.dm_messages
    WHERE conversation_id = c.id
    ORDER BY sent_at DESC, id DESC
    LIMIT 1
  ) lm ON true`;

function toConversation(r: ConversationRow): ConversationRecord {
  return {
    id: r.id,
    listingId: r.listing_id,
    buyerAuthorId: r.buyer_author_id,
    sellerAuthorId: r.seller_author_id,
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
    async findByListingAndBuyer(listingId, buyerAuthorId) {
      const { rows } = await pool.query<ConversationRow>(
        `SELECT ${C_COLUMNS} FROM content.dm_conversations c WHERE c.listing_id = $1 AND c.buyer_author_id = $2`,
        [listingId, buyerAuthorId],
      );
      return rows[0] ? toConversation(rows[0]) : null;
    },
    async getOrCreate(n) {
      // ON CONFLICT DO NOTHING returns no row when it already existed; then read it back.
      const inserted = await pool.query<ConversationRow>(
        `INSERT INTO content.dm_conversations AS c (listing_id, buyer_author_id, seller_author_id, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (listing_id, buyer_author_id) DO NOTHING
         RETURNING ${C_COLUMNS}`,
        [n.listingId, n.buyerAuthorId, n.sellerAuthorId, n.createdAt],
      );
      if (inserted.rows[0]) return toConversation(inserted.rows[0]);
      const existing = await repo.findByListingAndBuyer(n.listingId, n.buyerAuthorId);
      if (!existing) throw new Error('Conversation get-or-create found no row');
      return existing;
    },
    async listOverviews(authorId) {
      const { rows } = await pool.query<OverviewRow>(
        `${OVERVIEW_SQL}
         WHERE c.buyer_author_id = $1 OR c.seller_author_id = $1
         ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id`,
        [authorId],
      );
      return rows.map(toOverview);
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
        const { rows } = await client.query<MessageRow>(
          `INSERT INTO content.dm_messages (conversation_id, sender_author_id, text, sent_at)
           VALUES ($1, $2, $3, $4)
           RETURNING ${M_COLUMNS}`,
          [n.conversationId, n.senderAuthorId, n.text, n.sentAt],
        );
        await client.query(
          `UPDATE content.dm_conversations
           SET last_message_at = GREATEST(COALESCE(last_message_at, $2), $2)
           WHERE id = $1`,
          [n.conversationId, n.sentAt],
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
