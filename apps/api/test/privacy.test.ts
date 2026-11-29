import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testEnv } from './env';
import { createHarness, STUDENT, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
beforeEach(() => h.reset());
afterAll(() => h.close());

async function asRole(url: string, sql: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(sql);
  } finally {
    await client.end();
  }
}

describe('identity is separated from content by Postgres roles', () => {
  it.each(['identity.accounts', 'identity.author_links'])('circle_content cannot read %s', async (table) => {
    await expect(asRole(testEnv.contentDatabaseUrl, `SELECT * FROM ${table}`)).rejects.toMatchObject({
      code: '42501', // insufficient_privilege
    });
  });

  it('circle_identity cannot use the content schema', async () => {
    await expect(asRole(testEnv.identityDatabaseUrl, 'CREATE TABLE content.x (id int)')).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('circle_identity cannot delete identity rows', async () => {
    await expect(asRole(testEnv.identityDatabaseUrl, 'DELETE FROM identity.accounts')).rejects.toMatchObject({
      code: '42501',
    });
  });
});

describe('circle_content can use content tables, never identity', () => {
  const AUTHOR = '00000000-0000-4000-8000-0000000000a1';

  it('can insert, read and update listings and DMs', async () => {
    const url = testEnv.contentDatabaseUrl;
    const { rows } = await asRole(
      url,
      `INSERT INTO content.listings (seller_author_id, title, price_paise, category, condition)
       VALUES ('${AUTHOR}', 'Lamp', 100, 'Hostel', 'Good') RETURNING id`,
    );
    const id = rows[0].id as string;
    await asRole(url, `UPDATE content.listings SET status = 'sold', sold_at = now() WHERE id = '${id}'`);
    const c = await asRole(
      url,
      `INSERT INTO content.dm_conversations (listing_id, buyer_author_id, seller_author_id)
       VALUES ('${id}', '00000000-0000-4000-8000-0000000000b2', '${AUTHOR}') RETURNING id`,
    );
    const cid = c.rows[0].id as string;
    await asRole(url, `INSERT INTO content.dm_messages (conversation_id, sender_author_id, text) VALUES ('${cid}', '${AUTHOR}', 'Hi')`);
    await asRole(url, `INSERT INTO content.dm_reads (conversation_id, author_id, last_read_at) VALUES ('${cid}', '${AUTHOR}', now())`);
    expect((await asRole(url, 'SELECT count(*)::int AS n FROM content.dm_messages')).rows[0].n).toBe(1);
  });

  it('cannot delete content (nothing is ever deleted)', async () => {
    await expect(asRole(testEnv.contentDatabaseUrl, 'DELETE FROM content.listings')).rejects.toMatchObject({ code: '42501' });
  });

  it.each(['content.listings', 'content.dm_conversations', 'content.dm_messages', 'content.dm_reads'])(
    'circle_identity cannot read %s',
    async (table) => {
      await expect(asRole(testEnv.identityDatabaseUrl, `SELECT * FROM ${table}`)).rejects.toMatchObject({ code: '42501' });
    },
  );

  it('content has no foreign key into identity', async () => {
    const { rows } = await h.ownerPool.query(
      `SELECT conname FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
       JOIN pg_class t ON t.oid = c.confrelid JOIN pg_namespace tn ON tn.oid = t.relnamespace
       WHERE n.nspname = 'content' AND c.contype = 'f' AND tn.nspname = 'identity'`,
    );
    expect(rows).toEqual([]);
  });
});

describe('circle_identity can update only the columns the app changes', () => {
  it.each([
    ['ms_oid', `'someone-else'`],
    ['enrollment', `'E23CSEU0001'`],
    ['kind', `'staff'`],
  ])('updating %s is denied', async (column, value) => {
    await h.signIn(STUDENT);
    await expect(
      asRole(testEnv.identityDatabaseUrl, `UPDATE identity.accounts SET ${column} = ${value}`),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('status, full_name, visibility and updated_at can still be updated', async () => {
    await h.signIn(STUDENT);
    const res = await asRole(
      testEnv.identityDatabaseUrl,
      `UPDATE identity.accounts SET status = 'active', full_name = 'X', visibility = '{}', updated_at = now()`,
    );
    expect(res.rowCount).toBe(1);
  });
});

describe('what we store', () => {
  it('never stores the raw email, tenant, subject or any token', async () => {
    const { token } = await h.signIn({ ...STUDENT, sub: 'subject-claim-xyz' });
    await h.confirm(token, { fullName: 'X' }).expect(200);

    const { rows } = await h.ownerPool.query('SELECT row_to_json(a)::text AS j FROM identity.accounts a');
    const row = rows[0].j as string;
    expect(row.toLowerCase()).not.toContain(STUDENT.preferred_username.toLowerCase());
    expect(row).not.toContain('2c5bdaf4');
    expect(row).not.toContain('subject-claim-xyz');
    expect(row).not.toContain(token!);
    expect(row).toContain('E••••••@bennett.edu.in');
  });

  it('the database refuses a raw email in masked_email', async () => {
    await expect(
      h.ownerPool.query(
        `INSERT INTO identity.accounts (ms_oid, kind, masked_email) VALUES ('o', 'staff', 'rahul.sharma@bennett.edu.in')`,
      ),
    ).rejects.toMatchObject({ code: '23514' }); // check_violation
  });

  it('Redis holds only the session hash and an account id', async () => {
    const { token } = await h.signIn(STUDENT);
    const keys = await h.redis.keys('*');
    for (const key of keys) {
      expect(key).not.toContain(token!);
      const type = await h.redis.type(key);
      const value = type === 'set' ? (await h.redis.smembers(key)).join(',') : type === 'string' ? await h.redis.get(key) : '';
      expect(value ?? '').not.toContain(token!);
      expect((value ?? '').toLowerCase()).not.toContain('bennett.edu.in');
      expect(value ?? '').not.toContain(STUDENT.oid);
    }
  });
});

describe('logs', () => {
  it('a full sign-in and sign-up never logs email, name, oid or enrollment', async () => {
    const { token } = await h.signIn(STUDENT);
    await h.getSession(token);
    await h.confirm(token, { fullName: 'Typed Name' }).expect(200);
    await h.getSession(token);
    await h.signIn({ ...STUDENT, preferred_username: 'e23cseu2281@gmail.com' }); // rejected path too
    await h.post('/api/auth/signout', token).expect(204);

    const out = h.logLines.join('\n');
    expect(h.logLines.length).toBeGreaterThan(5);
    expect(out).toContain('"reason":"not_bennett"');
    for (const secret of [
      'e23cseu2281', // email local part / enrollment, any case
      'bennett.edu.in',
      'gmail.com',
      'ansh', // any part of the name
      'sonkar',
      'typed name',
      STUDENT.oid.toLowerCase(),
      token!.toLowerCase(),
    ]) {
      expect(out.toLowerCase()).not.toContain(secret);
    }
  });
});
