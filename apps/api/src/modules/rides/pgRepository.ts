import type { Pool, PoolClient } from 'pg';
import type { LockedRideTx, RidesRepository } from './repository';
import type { RideChatMessageRecord, RideChatOverview, RideRecord, SeatRequestRecord } from './types';

interface RideRow {
  id: string;
  owner_author_id: string;
  direction: RideRecord['direction'];
  destination: string;
  depart_at: Date;
  window_end: Date | null;
  seats_total: number;
  note: string | null;
  meet_point: string | null;
  status: RideRecord['status'];
  created_at: Date;
  accepted_count: string; // count() comes back as a bigint string
}

interface RequestRow {
  id: string;
  ride_id: string;
  rider_author_id: string;
  status: SeatRequestRecord['status'];
  declined_because_full: boolean;
  declined_because_host_left: boolean;
  created_at: Date;
  decided_at: Date | null;
}

const R_BASE =
  'r.id, r.owner_author_id, r.direction, r.destination, r.depart_at, r.window_end, r.seats_total, r.note, r.meet_point, r.status, r.created_at';
const ACCEPTED_COUNT =
  "(SELECT count(*) FROM content.ride_requests q WHERE q.ride_id = r.id AND q.status = 'accepted') AS accepted_count";
const R_SELECT = `SELECT ${R_BASE}, ${ACCEPTED_COUNT} FROM content.rides r`;
const UPCOMING = "r.status IN ('open', 'full', 'closed') AND r.depart_at > $1";
const Q_COLUMNS = 'id, ride_id, rider_author_id, status, declined_because_full, declined_because_host_left, created_at, decided_at';
const M_COLUMNS = 'id, ride_id, author_id, kind, text, sent_at';
/** Over before $2: departed, or cancelled (a ride cancelled before migration 022 counts from departure). */
const ENDED = "(depart_at < $2 OR (status = 'cancelled' AND COALESCE(cancelled_at, depart_at) < $2))";
/** The author owns the ride or holds an accepted seat in it (`$2`). */
const MEMBER = `(r.owner_author_id = $2
  OR EXISTS (SELECT 1 FROM content.ride_requests q
             WHERE q.ride_id = r.id AND q.rider_author_id = $2 AND q.status = 'accepted'))`;

interface ChatMessageRow {
  id: string;
  ride_id: string;
  author_id: string;
  kind: RideChatMessageRecord['kind'];
  text: string | null;
  sent_at: Date;
}

interface ChatOverviewRow {
  ride_id: string;
  lm_id: string | null;
  lm_author_id: string | null;
  lm_kind: RideChatMessageRecord['kind'] | null;
  lm_text: string | null;
  lm_sent_at: Date | null;
  unread: string; // count() comes back as a bigint string
}

function toRide(r: RideRow): RideRecord {
  return {
    id: r.id,
    ownerAuthorId: r.owner_author_id,
    direction: r.direction,
    destination: r.destination,
    departAt: r.depart_at,
    windowEnd: r.window_end,
    seatsTotal: r.seats_total,
    note: r.note,
    meetPoint: r.meet_point,
    status: r.status,
    createdAt: r.created_at,
    acceptedCount: Number(r.accepted_count),
  };
}

function toRequest(r: RequestRow): SeatRequestRecord {
  return {
    id: r.id,
    rideId: r.ride_id,
    riderAuthorId: r.rider_author_id,
    status: r.status,
    declinedBecauseFull: r.declined_because_full,
    declinedBecauseHostLeft: r.declined_because_host_left,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
  };
}

function toChatMessage(r: ChatMessageRow): RideChatMessageRecord {
  return { id: r.id, rideId: r.ride_id, authorId: r.author_id, kind: r.kind, text: r.text, sentAt: r.sent_at };
}

function toChatOverview(r: ChatOverviewRow): RideChatOverview {
  const lastMessage =
    r.lm_id && r.lm_author_id && r.lm_kind && r.lm_sent_at
      ? { id: r.lm_id, rideId: r.ride_id, authorId: r.lm_author_id, kind: r.lm_kind, text: r.lm_text, sentAt: r.lm_sent_at }
      : null;
  return { lastMessage, unread: Number(r.unread) };
}

type Queryable = Pool | PoolClient;

/** Accepted requests on any of `rideIds`, in the order they were accepted. */
async function listAccepted(db: Queryable, rideIds: readonly string[]): Promise<SeatRequestRecord[]> {
  if (rideIds.length === 0) return [];
  const { rows } = await db.query<RequestRow>(
    `SELECT ${Q_COLUMNS} FROM content.ride_requests
     WHERE ride_id = ANY($1::uuid[]) AND status = 'accepted'
     ORDER BY decided_at, id`,
    [rideIds],
  );
  return rows.map(toRequest);
}

async function updateRequestStatus(
  db: Queryable,
  ...[id, from, to, decidedAt]: Parameters<RidesRepository['updateRequestStatus']>
): Promise<SeatRequestRecord | null> {
  const { rows } = await db.query<RequestRow>(
    `UPDATE content.ride_requests
     SET status = $3, decided_at = $4, declined_because_full = false, declined_because_host_left = false
     WHERE id = $1 AND status = $2
     RETURNING ${Q_COLUMNS}`,
    [id, from, to, decidedAt],
  );
  return rows[0] ? toRequest(rows[0]) : null;
}

/** Connected as `circle_content`. */
export function createPgRidesRepository(pool: Pool): RidesRepository {
  return {
    async insertRide(n) {
      const { rows } = await pool.query<RideRow>(
        `INSERT INTO content.rides AS r
           (owner_author_id, direction, destination, depart_at, window_end, seats_total, note, meet_point, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING ${R_BASE}, 0 AS accepted_count`,
        [n.ownerAuthorId, n.direction, n.destination, n.departAt, n.windowEnd, n.seatsTotal, n.note, n.meetPoint, n.status, n.createdAt],
      );
      const row = rows[0];
      if (!row) throw new Error('Ride insert returned no row');
      return toRide(row);
    },
    async findRide(id) {
      const { rows } = await pool.query<RideRow>(`${R_SELECT} WHERE r.id = $1`, [id]);
      return rows[0] ? toRide(rows[0]) : null;
    },
    async listUpcoming(since) {
      const { rows } = await pool.query<RideRow>(`${R_SELECT} WHERE ${UPCOMING} ORDER BY r.depart_at, r.id`, [since]);
      return rows.map(toRide);
    },
    async listUpcomingFor(authorId, since) {
      const { rows } = await pool.query<RideRow>(
        `${R_SELECT} WHERE ${UPCOMING} AND ${MEMBER} ORDER BY r.depart_at, r.id`,
        [since, authorId],
      );
      return rows.map(toRide);
    },
    async listByOwner(ownerAuthorId) {
      const { rows } = await pool.query<RideRow>(
        `${R_SELECT} WHERE r.owner_author_id = $1 ORDER BY r.depart_at, r.id`,
        [ownerAuthorId],
      );
      return rows.map(toRide);
    },

    async findRequest(id) {
      const { rows } = await pool.query<RequestRow>(`SELECT ${Q_COLUMNS} FROM content.ride_requests WHERE id = $1`, [id]);
      return rows[0] ? toRequest(rows[0]) : null;
    },
    async findRequestFor(rideId, riderAuthorId) {
      const { rows } = await pool.query<RequestRow>(
        `SELECT ${Q_COLUMNS} FROM content.ride_requests WHERE ride_id = $1 AND rider_author_id = $2`,
        [rideId, riderAuthorId],
      );
      return rows[0] ? toRequest(rows[0]) : null;
    },
    async listRequestsByRider(riderAuthorId, rideIds) {
      if (rideIds.length === 0) return [];
      const { rows } = await pool.query<RequestRow>(
        `SELECT ${Q_COLUMNS} FROM content.ride_requests WHERE rider_author_id = $1 AND ride_id = ANY($2::uuid[])`,
        [riderAuthorId, rideIds],
      );
      return rows.map(toRequest);
    },
    listAccepted: (rideIds) => listAccepted(pool, rideIds),
    async insertRequest(n) {
      const { rows } = await pool.query<RequestRow>(
        `INSERT INTO content.ride_requests (ride_id, rider_author_id, status, created_at)
         VALUES ($1, $2, 'requested', $3)
         ON CONFLICT (ride_id, rider_author_id) DO NOTHING
         RETURNING ${Q_COLUMNS}`,
        [n.rideId, n.riderAuthorId, n.createdAt],
      );
      return rows[0] ? toRequest(rows[0]) : null;
    },
    updateRequestStatus: (...args) => updateRequestStatus(pool, ...args),

    async listChatRidesFor(authorId, since) {
      const { rows } = await pool.query<RideRow>(
        `${R_SELECT} WHERE r.status <> 'cancelled' AND r.depart_at > $1 AND ${MEMBER}`,
        [since, authorId],
      );
      return rows.map(toRide);
    },
    async endedAmong(ids, cutoff) {
      if (ids.length === 0) return [];
      const { rows } = await pool.query<{ id: string }>(`SELECT id FROM content.rides WHERE id = ANY($1::uuid[]) AND ${ENDED}`, [ids, cutoff]);
      return rows.map((r) => r.id);
    },
    async endedWithChat(cutoff) {
      const { rows } = await pool.query<{ id: string }>(
        `SELECT id FROM content.rides WHERE ${ENDED.replaceAll('$2', '$1')}
           AND EXISTS (SELECT 1 FROM content.ride_chat_messages m WHERE m.ride_id = content.rides.id)`,
        [cutoff],
      );
      return rows.map((r) => r.id);
    },
    async eraseChats(ids) {
      if (ids.length === 0) return;
      await pool.query('DELETE FROM content.ride_chat_reads WHERE ride_id = ANY($1::uuid[])', [ids]);
      await pool.query('DELETE FROM content.ride_chat_messages WHERE ride_id = ANY($1::uuid[])', [ids]);
    },
    async listChatMessages(rideId) {
      const { rows } = await pool.query<ChatMessageRow>(
        `SELECT ${M_COLUMNS} FROM content.ride_chat_messages WHERE ride_id = $1 ORDER BY sent_at, id`,
        [rideId],
      );
      return rows.map(toChatMessage);
    },
    async chatOverviews(rideIds, authorId) {
      if (rideIds.length === 0) return new Map();
      const { rows } = await pool.query<ChatOverviewRow>(
        `SELECT ids.ride_id,
                lm.id AS lm_id, lm.author_id AS lm_author_id, lm.kind AS lm_kind, lm.text AS lm_text, lm.sent_at AS lm_sent_at,
                (SELECT count(*) FROM content.ride_chat_messages m
                   WHERE m.ride_id = ids.ride_id
                     AND m.author_id <> $2
                     AND m.sent_at > COALESCE(rd.last_read_at, '-infinity'::timestamptz)) AS unread
         FROM unnest($1::uuid[]) AS ids (ride_id)
         LEFT JOIN content.ride_chat_reads rd ON rd.ride_id = ids.ride_id AND rd.author_id = $2
         LEFT JOIN LATERAL (
           SELECT id, author_id, kind, text, sent_at FROM content.ride_chat_messages
           WHERE ride_id = ids.ride_id
           ORDER BY sent_at DESC, id DESC
           LIMIT 1
         ) lm ON true`,
        [rideIds, authorId],
      );
      return new Map(rows.map((r) => [r.ride_id, toChatOverview(r)]));
    },
    async advanceChatRead(rideId, authorId, at) {
      await pool.query(
        `INSERT INTO content.ride_chat_reads AS r (ride_id, author_id, last_read_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (ride_id, author_id)
         DO UPDATE SET last_read_at = GREATEST(r.last_read_at, EXCLUDED.last_read_at)`,
        [rideId, authorId, at],
      );
    },

    async withLockedRide(rideId, work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Lock first; every writer that changes the seats taken takes this lock, so the count
        // read next (a new snapshot under READ COMMITTED) is current until COMMIT.
        const locked = await client.query('SELECT 1 FROM content.rides WHERE id = $1 FOR UPDATE', [rideId]);
        if (locked.rowCount === 0) {
          await client.query('ROLLBACK');
          return null;
        }
        const { rows } = await client.query<RideRow>(`${R_SELECT} WHERE r.id = $1`, [rideId]);
        const row = rows[0];
        if (!row) throw new Error('Locked ride vanished');
        const declineWaiting = async (decidedAt: Date, because: 'full' | 'hostLeft') => {
          const { rows: declined } = await client.query<{ rider_author_id: string }>(
            `UPDATE content.ride_requests
             SET status = 'declined', declined_because_full = $3, declined_because_host_left = $4, decided_at = $2
             WHERE ride_id = $1 AND status = 'requested' RETURNING rider_author_id`,
            [rideId, decidedAt, because === 'full', because === 'hostLeft'],
          );
          return declined.map((r) => r.rider_author_id);
        };
        const tx: LockedRideTx = {
          updateRequestStatus: (...args) => updateRequestStatus(client, ...args),
          async updateRideStatus(from, to, at) {
            const res = await client.query(
              `UPDATE content.rides SET status = $3, cancelled_at = CASE WHEN $3 = 'cancelled' THEN $4::timestamptz ELSE cancelled_at END
               WHERE id = $1 AND status = $2`,
              [rideId, from, to, at ?? null],
            );
            return res.rowCount === 1;
          },
          async setOwner(from, to) {
            const res = await client.query('UPDATE content.rides SET owner_author_id = $3 WHERE id = $1 AND owner_author_id = $2', [
              rideId,
              from,
              to,
            ]);
            return res.rowCount === 1;
          },
          listAccepted: () => listAccepted(client, [rideId]),
          declineWaiting: (decidedAt) => declineWaiting(decidedAt, 'full'),
          declineWaitingBecauseHostLeft: (decidedAt) => declineWaiting(decidedAt, 'hostLeft'),
          async insertChatMessage(n) {
            const { rows } = await client.query<ChatMessageRow>(
              `INSERT INTO content.ride_chat_messages (ride_id, author_id, kind, text, sent_at)
               VALUES ($1, $2, $3, $4, $5)
               RETURNING ${M_COLUMNS}`,
              [rideId, n.authorId, n.kind, n.text, n.sentAt],
            );
            const row = rows[0];
            if (!row) throw new Error('Chat message insert returned no row');
            return toChatMessage(row);
          },
        };
        const result = await work(toRide(row), tx);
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
