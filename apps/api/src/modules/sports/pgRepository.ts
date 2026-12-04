import type { Pool, PoolClient } from 'pg';
import type { LockedMatchTx, SportsRepository } from './repository';
import type { MatchChatMessageRecord, MatchChatOverview, MatchRecord, RequestRecord } from './types';

interface MatchRow {
  id: string;
  organizer_author_id: string;
  sport: MatchRecord['sport'];
  starts_at: Date;
  players_total: number;
  players_already_in: number;
  venue: string | null;
  level: string | null;
  status: MatchRecord['status'];
  created_at: Date;
  accepted_count: string; // count() comes back as a bigint string
}

interface RequestRow {
  id: string;
  match_id: string;
  player_author_id: string;
  status: RequestRecord['status'];
  declined_because_host_left: boolean;
  created_at: Date;
  decided_at: Date | null;
}

interface ChatMessageRow {
  id: string;
  match_id: string;
  author_id: string;
  kind: MatchChatMessageRecord['kind'];
  text: string | null;
  sent_at: Date;
}

interface ChatOverviewRow {
  match_id: string;
  lm_id: string | null;
  lm_author_id: string | null;
  lm_kind: MatchChatMessageRecord['kind'] | null;
  lm_text: string | null;
  lm_sent_at: Date | null;
  unread: string; // count() comes back as a bigint string
}

const M_BASE =
  'm.id, m.organizer_author_id, m.sport, m.starts_at, m.players_total, m.players_already_in, m.venue, m.level, m.status, m.created_at';
const ACCEPTED_COUNT =
  "(SELECT count(*) FROM content.match_requests r WHERE r.match_id = m.id AND r.status = 'accepted') AS accepted_count";
const M_SELECT = `SELECT ${M_BASE}, ${ACCEPTED_COUNT} FROM content.matches m`;
const UPCOMING = "m.status IN ('recruiting', 'full') AND m.starts_at > $1";
const R_COLUMNS = 'id, match_id, player_author_id, status, declined_because_host_left, created_at, decided_at';
const C_COLUMNS = 'id, match_id, author_id, kind, text, sent_at';
/** Over before $2: started, or cancelled (a match cancelled before migration 022 counts from its start). */
const ENDED = "(starts_at < $2 OR (status = 'cancelled' AND COALESCE(cancelled_at, starts_at) < $2))";
/** The author organizes the match or holds an accepted spot in it (`$2`). */
const MEMBER = `(m.organizer_author_id = $2
  OR EXISTS (SELECT 1 FROM content.match_requests r
             WHERE r.match_id = m.id AND r.player_author_id = $2 AND r.status = 'accepted'))`;

function toMatch(r: MatchRow): MatchRecord {
  return {
    id: r.id,
    organizerAuthorId: r.organizer_author_id,
    sport: r.sport,
    startsAt: r.starts_at,
    playersTotal: r.players_total,
    playersAlreadyIn: r.players_already_in,
    venue: r.venue,
    level: r.level,
    status: r.status,
    createdAt: r.created_at,
    acceptedCount: Number(r.accepted_count),
  };
}

function toRequest(r: RequestRow): RequestRecord {
  return {
    id: r.id,
    matchId: r.match_id,
    playerAuthorId: r.player_author_id,
    status: r.status,
    declinedBecauseHostLeft: r.declined_because_host_left,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
  };
}

function toChatMessage(r: ChatMessageRow): MatchChatMessageRecord {
  return { id: r.id, matchId: r.match_id, authorId: r.author_id, kind: r.kind, text: r.text, sentAt: r.sent_at };
}

function toChatOverview(r: ChatOverviewRow): MatchChatOverview {
  const lastMessage =
    r.lm_id && r.lm_author_id && r.lm_kind && r.lm_sent_at
      ? { id: r.lm_id, matchId: r.match_id, authorId: r.lm_author_id, kind: r.lm_kind, text: r.lm_text, sentAt: r.lm_sent_at }
      : null;
  return { lastMessage, unread: Number(r.unread) };
}

type Queryable = Pool | PoolClient;

/** Accepted requests on any of `matchIds`, in the order they were accepted. */
async function listAccepted(db: Queryable, matchIds: readonly string[]): Promise<RequestRecord[]> {
  if (matchIds.length === 0) return [];
  const { rows } = await db.query<RequestRow>(
    `SELECT ${R_COLUMNS} FROM content.match_requests
     WHERE match_id = ANY($1::uuid[]) AND status = 'accepted'
     ORDER BY decided_at, id`,
    [matchIds],
  );
  return rows.map(toRequest);
}

async function updateRequestStatus(
  db: Queryable,
  ...[id, from, to, decidedAt]: Parameters<SportsRepository['updateRequestStatus']>
): Promise<RequestRecord | null> {
  const { rows } = await db.query<RequestRow>(
    `UPDATE content.match_requests SET status = $3, decided_at = $4, declined_because_host_left = false
     WHERE id = $1 AND status = $2
     RETURNING ${R_COLUMNS}`,
    [id, from, to, decidedAt],
  );
  return rows[0] ? toRequest(rows[0]) : null;
}

/** Connected as `circle_content`. */
export function createPgSportsRepository(pool: Pool): SportsRepository {
  return {
    async insertMatch(n) {
      const { rows } = await pool.query<MatchRow>(
        `INSERT INTO content.matches AS m (organizer_author_id, sport, starts_at, players_total, players_already_in, venue, level, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'recruiting', $8)
         RETURNING ${M_BASE}, 0 AS accepted_count`,
        [n.organizerAuthorId, n.sport, n.startsAt, n.playersTotal, n.playersAlreadyIn, n.venue, n.level, n.createdAt],
      );
      const row = rows[0];
      if (!row) throw new Error('Match insert returned no row');
      return toMatch(row);
    },
    async findMatch(id) {
      const { rows } = await pool.query<MatchRow>(`${M_SELECT} WHERE m.id = $1`, [id]);
      return rows[0] ? toMatch(rows[0]) : null;
    },
    async listUpcoming(since) {
      const { rows } = await pool.query<MatchRow>(`${M_SELECT} WHERE ${UPCOMING} ORDER BY m.starts_at, m.id`, [since]);
      return rows.map(toMatch);
    },
    async listUpcomingFor(authorId, since) {
      const { rows } = await pool.query<MatchRow>(
        `${M_SELECT} WHERE ${UPCOMING} AND ${MEMBER} ORDER BY m.starts_at, m.id`,
        [since, authorId],
      );
      return rows.map(toMatch);
    },
    async listByOrganizer(organizerAuthorId) {
      const { rows } = await pool.query<MatchRow>(
        `${M_SELECT} WHERE m.organizer_author_id = $1 ORDER BY m.starts_at, m.id`,
        [organizerAuthorId],
      );
      return rows.map(toMatch);
    },

    async findRequest(id) {
      const { rows } = await pool.query<RequestRow>(`SELECT ${R_COLUMNS} FROM content.match_requests WHERE id = $1`, [id]);
      return rows[0] ? toRequest(rows[0]) : null;
    },
    async findRequestFor(matchId, playerAuthorId) {
      const { rows } = await pool.query<RequestRow>(
        `SELECT ${R_COLUMNS} FROM content.match_requests WHERE match_id = $1 AND player_author_id = $2`,
        [matchId, playerAuthorId],
      );
      return rows[0] ? toRequest(rows[0]) : null;
    },
    async listRequestsByPlayer(playerAuthorId, matchIds) {
      if (matchIds.length === 0) return [];
      const { rows } = await pool.query<RequestRow>(
        `SELECT ${R_COLUMNS} FROM content.match_requests WHERE player_author_id = $1 AND match_id = ANY($2::uuid[])`,
        [playerAuthorId, matchIds],
      );
      return rows.map(toRequest);
    },
    listAccepted: (matchIds) => listAccepted(pool, matchIds),
    async insertRequest(n) {
      const { rows } = await pool.query<RequestRow>(
        `INSERT INTO content.match_requests (match_id, player_author_id, status, created_at)
         VALUES ($1, $2, 'requested', $3)
         ON CONFLICT (match_id, player_author_id) DO NOTHING
         RETURNING ${R_COLUMNS}`,
        [n.matchId, n.playerAuthorId, n.createdAt],
      );
      return rows[0] ? toRequest(rows[0]) : null;
    },
    updateRequestStatus: (...args) => updateRequestStatus(pool, ...args),

    async listChatMatchesFor(authorId, since) {
      const { rows } = await pool.query<MatchRow>(
        `${M_SELECT} WHERE m.status <> 'cancelled' AND m.starts_at > $1 AND ${MEMBER}`,
        [since, authorId],
      );
      return rows.map(toMatch);
    },
    async endedAmong(ids, cutoff) {
      if (ids.length === 0) return [];
      const { rows } = await pool.query<{ id: string }>(`SELECT id FROM content.matches WHERE id = ANY($1::uuid[]) AND ${ENDED}`, [ids, cutoff]);
      return rows.map((r) => r.id);
    },
    async endedWithChat(cutoff) {
      const { rows } = await pool.query<{ id: string }>(
        `SELECT id FROM content.matches WHERE ${ENDED.replaceAll('$2', '$1')}
           AND EXISTS (SELECT 1 FROM content.match_chat_messages c WHERE c.match_id = content.matches.id)`,
        [cutoff],
      );
      return rows.map((r) => r.id);
    },
    async eraseChats(ids) {
      if (ids.length === 0) return;
      await pool.query('DELETE FROM content.match_chat_reads WHERE match_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM content.match_chat_messages WHERE match_id = ANY($1::uuid[])', [ids]);
    },
    async listChatMessages(matchId) {
      const { rows } = await pool.query<ChatMessageRow>(
        `SELECT ${C_COLUMNS} FROM content.match_chat_messages WHERE match_id = $1 ORDER BY sent_at, id`,
        [matchId],
      );
      return rows.map(toChatMessage);
    },
    async chatOverviews(matchIds, authorId) {
      if (matchIds.length === 0) return new Map();
      const { rows } = await pool.query<ChatOverviewRow>(
        `SELECT ids.match_id,
                lm.id AS lm_id, lm.author_id AS lm_author_id, lm.kind AS lm_kind, lm.text AS lm_text, lm.sent_at AS lm_sent_at,
                (SELECT count(*) FROM content.match_chat_messages c
                   WHERE c.match_id = ids.match_id
                     AND c.author_id <> $2
                     AND c.sent_at > COALESCE(rd.last_read_at, '-infinity'::timestamptz)) AS unread
         FROM unnest($1::uuid[]) AS ids (match_id)
         LEFT JOIN content.match_chat_reads rd ON rd.match_id = ids.match_id AND rd.author_id = $2
         LEFT JOIN LATERAL (
           SELECT id, author_id, kind, text, sent_at FROM content.match_chat_messages
           WHERE match_id = ids.match_id
           ORDER BY sent_at DESC, id DESC
           LIMIT 1
         ) lm ON true`,
        [matchIds, authorId],
      );
      return new Map(rows.map((r) => [r.match_id, toChatOverview(r)]));
    },
    async advanceChatRead(matchId, authorId, at) {
      await pool.query(
        `INSERT INTO content.match_chat_reads AS r (match_id, author_id, last_read_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (match_id, author_id)
         DO UPDATE SET last_read_at = GREATEST(r.last_read_at, EXCLUDED.last_read_at)`,
        [matchId, authorId, at],
      );
    },

    async withLockedMatch(matchId, work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Lock first; every writer that changes players_in or the organizer takes this lock, so the
        // count read next (a new snapshot under READ COMMITTED) is current until COMMIT.
        const locked = await client.query('SELECT 1 FROM content.matches WHERE id = $1 FOR UPDATE', [matchId]);
        if (locked.rowCount === 0) {
          await client.query('ROLLBACK');
          return null;
        }
        const { rows } = await client.query<MatchRow>(`${M_SELECT} WHERE m.id = $1`, [matchId]);
        const row = rows[0];
        if (!row) throw new Error('Locked match vanished');
        const tx: LockedMatchTx = {
          updateRequestStatus: (...args) => updateRequestStatus(client, ...args),
          async updateMatchStatus(from, to, at) {
            const res = await client.query(
              `UPDATE content.matches SET status = $3, cancelled_at = CASE WHEN $3 = 'cancelled' THEN $4::timestamptz ELSE cancelled_at END
               WHERE id = $1 AND status = $2`,
              [matchId, from, to, at ?? null],
            );
            return res.rowCount === 1;
          },
          async setOrganizer(from, to) {
            const res = await client.query(
              'UPDATE content.matches SET organizer_author_id = $3 WHERE id = $1 AND organizer_author_id = $2',
              [matchId, from, to],
            );
            return res.rowCount === 1;
          },
          listAccepted: () => listAccepted(client, [matchId]),
          async declineWaitingBecauseHostLeft(decidedAt) {
            const { rows: declined } = await client.query<{ player_author_id: string }>(
              `UPDATE content.match_requests
               SET status = 'declined', declined_because_host_left = true, decided_at = $2
               WHERE match_id = $1 AND status = 'requested' RETURNING player_author_id`,
              [matchId, decidedAt],
            );
            return declined.map((r) => r.player_author_id);
          },
          async insertChatMessage(n) {
            const { rows: inserted } = await client.query<ChatMessageRow>(
              `INSERT INTO content.match_chat_messages (match_id, author_id, kind, text, sent_at)
               VALUES ($1, $2, $3, $4, $5)
               RETURNING ${C_COLUMNS}`,
              [matchId, n.authorId, n.kind, n.text, n.sentAt],
            );
            const line = inserted[0];
            if (!line) throw new Error('Chat message insert returned no row');
            return toChatMessage(line);
          },
        };
        const result = await work(toMatch(row), tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
