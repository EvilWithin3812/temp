import type { Pool, PoolClient } from 'pg';
import type { LockedMatchTx, SportsRepository } from './repository';
import type { MatchRecord, RequestRecord } from './types';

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
  created_at: Date;
  decided_at: Date | null;
}

const M_BASE =
  'm.id, m.organizer_author_id, m.sport, m.starts_at, m.players_total, m.players_already_in, m.venue, m.level, m.status, m.created_at';
const ACCEPTED_COUNT =
  "(SELECT count(*) FROM content.match_requests r WHERE r.match_id = m.id AND r.status = 'accepted') AS accepted_count";
const M_SELECT = `SELECT ${M_BASE}, ${ACCEPTED_COUNT} FROM content.matches m`;
const UPCOMING = "m.status IN ('recruiting', 'full') AND m.starts_at > $1";
const R_COLUMNS = 'id, match_id, player_author_id, status, created_at, decided_at';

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
    createdAt: r.created_at,
    decidedAt: r.decided_at,
  };
}

type Queryable = Pool | PoolClient;

async function updateRequestStatus(
  db: Queryable,
  ...[id, from, to, decidedAt]: Parameters<SportsRepository['updateRequestStatus']>
): Promise<RequestRecord | null> {
  const { rows } = await db.query<RequestRow>(
    `UPDATE content.match_requests SET status = $3, decided_at = $4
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
        `${M_SELECT}
         WHERE ${UPCOMING}
           AND (m.organizer_author_id = $2
                OR EXISTS (SELECT 1 FROM content.match_requests r
                           WHERE r.match_id = m.id AND r.player_author_id = $2 AND r.status = 'accepted'))
         ORDER BY m.starts_at, m.id`,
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

    async withLockedMatch(matchId, work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Lock first; every writer that changes players_in takes this lock, so the count read
        // next (a new snapshot under READ COMMITTED) is current until COMMIT.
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
          async updateMatchStatus(from, to) {
            const res = await client.query('UPDATE content.matches SET status = $3 WHERE id = $1 AND status = $2', [matchId, from, to]);
            return res.rowCount === 1;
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
