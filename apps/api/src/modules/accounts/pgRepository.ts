import type { Pool } from 'pg';
import type { AccountsRepository } from './repository';
import type { AccountRecord, NameStyle } from './types';

interface AccountRow {
  id: string;
  enrollment: string;
  email: string;
  full_name: string;
  name_style: NameStyle;
  created_at: Date;
}

const COLUMNS = 'id, enrollment, email, full_name, name_style, created_at';

function toRecord(r: AccountRow): AccountRecord {
  return {
    id: r.id,
    enrollment: r.enrollment,
    email: r.email,
    fullName: r.full_name,
    nameStyle: r.name_style,
    createdAt: r.created_at,
  };
}

export function createPgAccountsRepository(pool: Pool): AccountsRepository {
  return {
    async findById(id) {
      const { rows } = await pool.query<AccountRow>(`SELECT ${COLUMNS} FROM accounts WHERE id = $1`, [id]);
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async findByIds(ids) {
      if (ids.length === 0) return [];
      const { rows } = await pool.query<AccountRow>(
        `SELECT ${COLUMNS} FROM accounts WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      return rows.map(toRecord);
    },
    async findByEnrollment(enrollment) {
      const { rows } = await pool.query<AccountRow>(
        `SELECT ${COLUMNS} FROM accounts WHERE enrollment = $1`,
        [enrollment],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async listAll() {
      const { rows } = await pool.query<AccountRow>(`SELECT ${COLUMNS} FROM accounts ORDER BY created_at, enrollment`);
      return rows.map(toRecord);
    },
    async upsertByEnrollment(a) {
      const { rows } = await pool.query<AccountRow>(
        `INSERT INTO accounts (enrollment, email, full_name, name_style)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (enrollment) DO UPDATE
           SET email = EXCLUDED.email, full_name = EXCLUDED.full_name, name_style = EXCLUDED.name_style
         RETURNING ${COLUMNS}`,
        [a.enrollment, a.email, a.fullName, a.nameStyle],
      );
      const row = rows[0];
      if (!row) throw new Error('Account upsert returned no row');
      return toRecord(row);
    },
  };
}
