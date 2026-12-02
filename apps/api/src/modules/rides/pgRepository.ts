import type { Pool, PoolClient } from 'pg';
import type { LockedRideTx, RidesRepository } from './repository';
import type { RideRecord, SeatRequestRecord } from './types';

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
  created_at: Date;
  decided_at: Date | null;
}

const R_BASE =
  'r.id, r.owner_author_id, r.direction, r.destination, r.depart_at, r.window_end, r.seats_total, r.note, r.meet_point, r.status, r.created_at';
const ACCEPTED_COUNT =
  "(SELECT count(*) FROM content.ride_requests q WHERE q.ride_id = r.id AND q.status = 'accepted') AS accepted_count";
const R_SELECT = `SELECT ${R_BASE}, ${ACCEPTED_COUNT} FROM content.rides r`;
const UPCOMING = "r.status IN ('open', 'full', 'closed') AND r.depart_at > $1";
const Q_COLUMNS = 'id, ride_id, rider_author_id, status, declined_because_full, created_at, decided_at';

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
    createdAt: r.created_at,
    decidedAt: r.decided_at,
  };
}

type Queryable = Pool | PoolClient;

async function updateRequestStatus(
  db: Queryable,
  ...[id, from, to, decidedAt]: Parameters<RidesRepository['updateRequestStatus']>
): Promise<SeatRequestRecord | null> {
  const { rows } = await db.query<RequestRow>(
    `UPDATE content.ride_requests SET status = $3, decided_at = $4, declined_because_full = false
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
        `${R_SELECT}
         WHERE ${UPCOMING}
           AND (r.owner_author_id = $2
                OR EXISTS (SELECT 1 FROM content.ride_requests q
                           WHERE q.ride_id = r.id AND q.rider_author_id = $2 AND q.status = 'accepted'))
         ORDER BY r.depart_at, r.id`,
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
    async listAccepted(rideIds) {
      if (rideIds.length === 0) return [];
      const { rows } = await pool.query<RequestRow>(
        `SELECT ${Q_COLUMNS} FROM content.ride_requests
         WHERE ride_id = ANY($1::uuid[]) AND status = 'accepted'
         ORDER BY decided_at, id`,
        [rideIds],
      );
      return rows.map(toRequest);
    },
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
        const tx: LockedRideTx = {
          updateRequestStatus: (...args) => updateRequestStatus(client, ...args),
          async updateRideStatus(from, to) {
            const res = await client.query('UPDATE content.rides SET status = $3 WHERE id = $1 AND status = $2', [rideId, from, to]);
            return res.rowCount === 1;
          },
          async declineWaiting(decidedAt) {
            const { rows } = await client.query<{ rider_author_id: string }>(
              `UPDATE content.ride_requests SET status = 'declined', declined_because_full = true, decided_at = $2
               WHERE ride_id = $1 AND status = 'requested' RETURNING rider_author_id`,
              [rideId, decidedAt],
            );
            return rows.map((r) => r.rider_author_id);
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
