import type { AccountKind } from '@circle/shared';
import type { Pool } from 'pg';
import type { AccountStatus } from './accountMachine';
import type { PeopleFilter, PeopleRepository } from './peopleRepository';

const SIGNED_UP = "a.status <> 'unverified'";
/** created_at to the millisecond: cursors carry a JS Date, and Postgres keeps microseconds. */
const CREATED_MS = "date_trunc('milliseconds', a.created_at)";

/** WHERE clause and values for a filter over `identity.accounts a`, values numbered from `start`. */
function where(filter: PeopleFilter, start = 1): { sql: string; values: unknown[] } {
  const parts = [SIGNED_UP];
  const values: unknown[] = [];
  const next = (v: unknown) => {
    values.push(v);
    return `$${start + values.length - 1}`;
  };
  if (filter.q) {
    // Escape LIKE wildcards: the search is a plain "contains".
    const p = next(`%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    parts.push(`(a.full_name ILIKE ${p} OR a.enrollment ILIKE ${p})`);
  }
  if (filter.kind) parts.push(`a.kind = ${next(filter.kind)}`);
  if (filter.programmeCodes) {
    const codes = filter.programmeCodes;
    parts.push(
      'in' in codes
        ? `a.programme_code = ANY(${next(codes.in)}::text[])`
        : `(a.programme_code IS NOT NULL AND NOT (a.programme_code = ANY(${next(codes.notIn)}::text[])))`,
    );
  }
  if (filter.batchYear !== undefined) parts.push(`a.batch_year = ${next(filter.batchYear)}`);
  return { sql: parts.join(' AND '), values };
}

type PersonDbRow = {
  id: string;
  kind: AccountKind;
  status: AccountStatus;
  full_name: string | null;
  enrollment: string | null;
  programme_code: string | null;
  batch_year: number | null;
  created_at: Date;
  last_seen: string | null;
};

/** Connected as `circle_identity`. Reads `identity.accounts` and `identity.account_days` only. */
export function createPgPeopleRepository(pool: Pool): PeopleRepository {
  const count = async (sql: string, values: unknown[] = []) => {
    const { rows } = await pool.query<{ n: string }>(sql, values);
    return Number(rows[0]?.n ?? 0);
  };

  return {
    countSignedUp(before) {
      return before
        ? count(`SELECT count(*) AS n FROM identity.accounts a WHERE ${SIGNED_UP} AND a.created_at < $1`, [before])
        : count(`SELECT count(*) AS n FROM identity.accounts a WHERE ${SIGNED_UP}`);
    },

    async firstSignUp() {
      const { rows } = await pool.query<{ first: Date | null }>(`SELECT min(a.created_at) AS first FROM identity.accounts a WHERE ${SIGNED_UP}`);
      return rows[0]?.first ?? null;
    },

    async breakdown() {
      const { rows } = await pool.query<{ kind: AccountKind; programme_code: string | null; batch_year: number | null; n: string }>(
        `SELECT a.kind, a.programme_code, a.batch_year, count(*) AS n FROM identity.accounts a
         WHERE ${SIGNED_UP} GROUP BY 1, 2, 3`,
      );
      return rows.map((r) => ({ kind: r.kind, programmeCode: r.programme_code, batchYear: r.batch_year, n: Number(r.n) }));
    },

    async list(filter, after, limit) {
      const w = where(filter);
      const values = [...w.values];
      let keyset = '';
      if (after) {
        values.push(after.createdAt, after.id);
        keyset = ` AND (${CREATED_MS}, a.id) < ($${values.length - 1}, $${values.length}::uuid)`;
      }
      values.push(limit);
      const { rows } = await pool.query<PersonDbRow>(
        `SELECT a.id, a.kind, a.status, a.full_name, a.enrollment, a.programme_code, a.batch_year, a.created_at,
                (SELECT to_char(max(d.day), 'YYYY-MM-DD') FROM identity.account_days d WHERE d.account_id = a.id) AS last_seen
         FROM identity.accounts a
         WHERE ${w.sql}${keyset}
         ORDER BY ${CREATED_MS} DESC, a.id DESC
         LIMIT $${values.length}`,
        values,
      );
      return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        fullName: r.full_name,
        enrollment: r.enrollment,
        programmeCode: r.programme_code,
        batchYear: r.batch_year,
        createdAt: r.created_at,
        lastSeenDay: r.last_seen,
      }));
    },

    countMatching(filter) {
      const w = where(filter);
      return count(`SELECT count(*) AS n FROM identity.accounts a WHERE ${w.sql}`, w.values);
    },

    countActive(fromDay, toDay) {
      return count('SELECT count(DISTINCT account_id) AS n FROM identity.account_days WHERE day BETWEEN $1 AND $2', [fromDay, toDay]);
    },

    async activeByDay(fromDay, toDay) {
      const { rows } = await pool.query<{ day: string; n: string }>(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day, count(*) AS n FROM identity.account_days
         WHERE day BETWEEN $1 AND $2 GROUP BY day ORDER BY day`,
        [fromDay, toDay],
      );
      return rows.map((r) => ({ day: r.day, n: Number(r.n) }));
    },

    async returning(createdFrom, createdTo, seenFromDay) {
      const { rows } = await pool.query<{ cohort: string; returned: string }>(
        `SELECT count(*) AS cohort,
                count(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM identity.account_days d WHERE d.account_id = a.id AND d.day >= $3
                )) AS returned
         FROM identity.accounts a
         WHERE ${SIGNED_UP} AND a.created_at >= $1 AND a.created_at < $2`,
        [createdFrom, createdTo, seenFromDay],
      );
      return { cohort: Number(rows[0]?.cohort ?? 0), returned: Number(rows[0]?.returned ?? 0) };
    },
  };
}
