import type { Visibility, AccountKind } from '@circle/shared';
import type { Pool, PoolClient } from 'pg';
import type { AccountStatus } from './accountMachine';
import type { AccountsRepository, AccountWriter } from './repository';
import { EnrollmentTaken, type Account } from './types';

type Db = Pool | PoolClient;

type Row = {
  id: string;
  kind: AccountKind;
  status: AccountStatus;
  full_name: string | null;
  enrollment: string | null;
  programme_code: string | null;
  batch_year: number | null;
  masked_email: string;
  visibility: Visibility;
  author_id: string | null;
};

const SELECT = `
  SELECT a.id, a.kind, a.status, a.full_name, a.enrollment, a.programme_code, a.batch_year,
         a.masked_email, a.visibility, l.author_id
  FROM identity.accounts a
  LEFT JOIN identity.author_links l ON l.account_id = a.id`;

function toAccount(r: Row): Account {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    fullName: r.full_name,
    enrollment: r.enrollment,
    programmeCode: r.programme_code,
    batchYear: r.batch_year,
    maskedEmail: r.masked_email,
    visibility: r.visibility,
    authorId: r.author_id,
  };
}

async function findById(db: Db, id: string, lock = false): Promise<Account | null> {
  const { rows } = await db.query<Row>(`${SELECT} WHERE a.id = $1${lock ? ' FOR UPDATE OF a' : ''}`, [id]);
  return rows[0] ? toAccount(rows[0]) : null;
}

/** Connected as `circle_identity`. */
export function createPgAccountsRepository(pool: Pool): AccountsRepository {
  return {
    async findByOid(msOid) {
      const { rows } = await pool.query<Row>(`${SELECT} WHERE a.ms_oid = $1`, [msOid]);
      return rows[0] ? toAccount(rows[0]) : null;
    },

    findById: (id) => findById(pool, id),

    async findByEnrollment(enrollment) {
      const { rows } = await pool.query<Row>(`${SELECT} WHERE a.enrollment = $1`, [enrollment]);
      return rows[0] ? toAccount(rows[0]) : null;
    },

    async findByAuthorIds(authorIds) {
      if (authorIds.length === 0) return [];
      const { rows } = await pool.query<Row>(`${SELECT} WHERE l.author_id = ANY($1::uuid[])`, [authorIds]);
      return rows.map(toAccount);
    },

    async listActive() {
      const { rows } = await pool.query<Row>(`${SELECT} WHERE a.status = 'active' ORDER BY a.created_at, a.id`);
      return rows.map(toAccount);
    },

    async insertIfAbsent(a) {
      try {
        await pool.query(
          `INSERT INTO identity.accounts (ms_oid, kind, full_name, enrollment, programme_code, batch_year, masked_email)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (ms_oid) DO NOTHING`,
          [a.msOid, a.kind, a.fullName, a.enrollment, a.programmeCode, a.batchYear, a.maskedEmail],
        );
      } catch (err) {
        // pg's error detail includes the enrollment value; drop it rather than pass it on.
        const e = err as { code?: unknown; constraint?: unknown };
        if (e.code === '23505' && e.constraint === 'accounts_enrollment_key') throw new EnrollmentTaken();
        throw err;
      }
    },

    async markSeen(accountId, day) {
      await pool.query(
        'INSERT INTO identity.account_days (account_id, day) VALUES ($1, $2) ON CONFLICT (account_id, day) DO NOTHING',
        [accountId, day],
      );
    },

    async withLockedAccount(id, fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const writer: AccountWriter = {
          async updateConfirmed(v) {
            await client.query(
              `UPDATE identity.accounts SET status = $2, full_name = $3, updated_at = now() WHERE id = $1`,
              [id, v.status, v.fullName],
            );
            const updated = await findById(client, id);
            if (!updated) throw new Error('Account vanished during update.');
            return updated;
          },
          async insertAuthorLink() {
            await client.query(`INSERT INTO identity.author_links (account_id) VALUES ($1)`, [id]);
          },
          async updateStatus(status) {
            await client.query(`UPDATE identity.accounts SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
          },
          async updateVisibility(visibility) {
            await client.query(`UPDATE identity.accounts SET visibility = $2::jsonb, updated_at = now() WHERE id = $1`, [
              id,
              JSON.stringify(visibility),
            ]);
            const updated = await findById(client, id);
            if (!updated) throw new Error('Account vanished during update.');
            return updated;
          },
        };
        const result = await fn(await findById(client, id, true), writer);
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
