import type { Pool, PoolClient } from 'pg';
import type { AccountKind, Visibility } from '@circle/shared';
import type { AccountStatus } from './accountMachine';

/** Database access for `identity.*` only. No rules here: the service decides, this reads and writes. */

type Db = Pool | PoolClient;

export type Account = {
  id: string;
  kind: AccountKind;
  status: AccountStatus;
  fullName: string | null;
  enrollment: string | null;
  programmeCode: string | null;
  batchYear: number | null;
  maskedEmail: string;
  rideNameStyle: 'first' | 'first_initial';
  visibility: Visibility;
};

export type NewAccount = {
  msOid: string;
  kind: AccountKind;
  fullName: string | null;
  enrollment: string | null;
  programmeCode: string | null;
  batchYear: number | null;
  maskedEmail: string;
};

type Row = {
  id: string;
  kind: AccountKind;
  status: AccountStatus;
  full_name: string | null;
  enrollment: string | null;
  programme_code: string | null;
  batch_year: number | null;
  masked_email: string;
  ride_name_style: 'first' | 'first_initial';
  visibility: Visibility;
};

const COLUMNS = `id, kind, status, full_name, enrollment, programme_code, batch_year, masked_email, ride_name_style, visibility`;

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
    rideNameStyle: r.ride_name_style,
    visibility: r.visibility,
  };
}

export async function insertIfAbsent(db: Db, a: NewAccount): Promise<void> {
  await db.query(
    `INSERT INTO identity.accounts (ms_oid, kind, full_name, enrollment, programme_code, batch_year, masked_email)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (ms_oid) DO NOTHING`,
    [a.msOid, a.kind, a.fullName, a.enrollment, a.programmeCode, a.batchYear, a.maskedEmail],
  );
}

export async function findByOid(db: Db, msOid: string): Promise<Account | null> {
  const { rows } = await db.query<Row>(`SELECT ${COLUMNS} FROM identity.accounts WHERE ms_oid = $1`, [msOid]);
  return rows[0] ? toAccount(rows[0]) : null;
}

export async function findById(db: Db, id: string, opts: { forUpdate?: boolean } = {}): Promise<Account | null> {
  const lock = opts.forUpdate ? ' FOR UPDATE' : '';
  const { rows } = await db.query<Row>(`SELECT ${COLUMNS} FROM identity.accounts WHERE id = $1${lock}`, [id]);
  return rows[0] ? toAccount(rows[0]) : null;
}

export async function updateConfirmed(
  db: Db,
  id: string,
  v: { status: AccountStatus; fullName: string; rideNameStyle: 'first' | 'first_initial' },
): Promise<Account> {
  const { rows } = await db.query<Row>(
    `UPDATE identity.accounts SET status = $2, full_name = $3, ride_name_style = $4, updated_at = now()
     WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, v.status, v.fullName, v.rideNameStyle],
  );
  return toAccount(rows[0]!);
}

export async function updateStatus(db: Db, id: string, status: AccountStatus): Promise<void> {
  await db.query(`UPDATE identity.accounts SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
}

export async function insertAuthorLink(db: Db, accountId: string): Promise<void> {
  await db.query(`INSERT INTO identity.author_links (account_id) VALUES ($1)`, [accountId]);
}
