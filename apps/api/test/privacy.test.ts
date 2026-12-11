import pg from 'pg';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testEnv } from './env';
import { createHarness, NOW, STAFF, STUDENT, type Harness } from './harness';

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
  it.each([
    'identity.accounts',
    'identity.author_links',
    'identity.sessions',
    'identity.sign_in_flows',
    'identity.rate_limits',
  ])('circle_content cannot read %s', async (table) => {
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
      `INSERT INTO content.dm_conversations (listing_id, starter_author_id, owner_author_id)
       VALUES ('${id}', '00000000-0000-4000-8000-0000000000b2', '${AUTHOR}') RETURNING id`,
    );
    const cid = c.rows[0].id as string;
    await asRole(url, `INSERT INTO content.dm_messages (conversation_id, sender_author_id, text) VALUES ('${cid}', '${AUTHOR}', 'Hi')`);
    await asRole(url, `INSERT INTO content.dm_reads (conversation_id, author_id, last_read_at) VALUES ('${cid}', '${AUTHOR}', now())`);
    expect((await asRole(url, 'SELECT count(*)::int AS n FROM content.dm_messages')).rows[0].n).toBe(1);
  });

  it('can insert, read and update matches, join requests and match DMs', async () => {
    const url = testEnv.contentDatabaseUrl;
    const PLAYER = '00000000-0000-4000-8000-0000000000b2';
    const { rows } = await asRole(
      url,
      `INSERT INTO content.matches (organizer_author_id, sport, starts_at, players_total, players_already_in)
       VALUES ('${AUTHOR}', 'Cricket', now() + interval '1 day', 8, 5) RETURNING id`,
    );
    const id = rows[0].id as string;
    const r = await asRole(
      url,
      `INSERT INTO content.match_requests (match_id, player_author_id) VALUES ('${id}', '${PLAYER}') RETURNING id`,
    );
    await asRole(url, `UPDATE content.match_requests SET status = 'accepted', decided_at = now() WHERE id = '${r.rows[0].id}'`);
    await asRole(url, `UPDATE content.matches SET status = 'full' WHERE id = '${id}'`);
    await asRole(
      url,
      `INSERT INTO content.dm_conversations (subject_kind, match_id, starter_author_id, owner_author_id)
       VALUES ('match', '${id}', '${PLAYER}', '${AUTHOR}')`,
    );
    expect((await asRole(url, 'SELECT count(*)::int AS n FROM content.match_requests')).rows[0].n).toBe(1);
  });

  it('can insert, read and update rides, seat requests and ride DMs', async () => {
    const url = testEnv.contentDatabaseUrl;
    const RIDER = '00000000-0000-4000-8000-0000000000b2';
    const { rows } = await asRole(
      url,
      `INSERT INTO content.rides (owner_author_id, direction, destination, depart_at, seats_total, status)
       VALUES ('${AUTHOR}', 'leaving', 'IGI Airport, T3', now() + interval '1 day', 2, 'open') RETURNING id`,
    );
    const id = rows[0].id as string;
    const r = await asRole(
      url,
      `INSERT INTO content.ride_requests (ride_id, rider_author_id) VALUES ('${id}', '${RIDER}') RETURNING id`,
    );
    await asRole(url, `UPDATE content.ride_requests SET status = 'accepted', decided_at = now() WHERE id = '${r.rows[0].id}'`);
    await asRole(url, `UPDATE content.rides SET status = 'full' WHERE id = '${id}'`);
    await asRole(
      url,
      `INSERT INTO content.dm_conversations (subject_kind, ride_id, starter_author_id, owner_author_id)
       VALUES ('ride', '${id}', '${RIDER}', '${AUTHOR}')`,
    );
    expect((await asRole(url, 'SELECT count(*)::int AS n FROM content.ride_requests')).rows[0].n).toBe(1);
  });

  it('a ride DM needs a ride id and nothing else', async () => {
    const url = testEnv.contentDatabaseUrl;
    const ride = await asRole(
      url,
      `INSERT INTO content.rides (owner_author_id, direction, destination, depart_at, seats_total, status)
       VALUES ('${AUTHOR}', 'leaving', 'Metro', now(), 3, 'open') RETURNING id`,
    );
    await expect(
      asRole(
        url,
        `INSERT INTO content.dm_conversations (subject_kind, match_id, starter_author_id, owner_author_id)
         VALUES ('ride', '${ride.rows[0].id}', '00000000-0000-4000-8000-0000000000b2', '${AUTHOR}')`,
      ),
    ).rejects.toMatchObject({ code: '23514' }); // check_violation
  });

  it('a DM is about exactly one subject, matching its kind', async () => {
    const url = testEnv.contentDatabaseUrl;
    const m = await asRole(
      url,
      `INSERT INTO content.matches (organizer_author_id, sport, starts_at, players_total, players_already_in)
       VALUES ('${AUTHOR}', 'Cricket', now(), 8, 5) RETURNING id`,
    );
    await expect(
      asRole(
        url,
        `INSERT INTO content.dm_conversations (subject_kind, match_id, starter_author_id, owner_author_id)
         VALUES ('listing', '${m.rows[0].id}', '00000000-0000-4000-8000-0000000000b2', '${AUTHOR}')`,
      ),
    ).rejects.toMatchObject({ code: '23514' }); // check_violation
  });

  it('cannot delete content: rides, games, listings and requests stay forever', async () => {
    for (const table of [
      'content.listings',
      'content.matches',
      'content.match_requests',
      'content.rides',
      'content.ride_requests',
      'content.posts',
      'content.lost_items',
    ]) {
      await expect(asRole(testEnv.contentDatabaseUrl, `DELETE FROM ${table}`)).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('can delete chats only: the hourly clean-up erases them once their subject is over (decision 45)', async () => {
    for (const table of [
      'content.dm_conversations',
      'content.dm_messages',
      'content.dm_reads',
      'content.ride_chat_messages',
      'content.ride_chat_reads',
      'content.match_chat_messages',
      'content.match_chat_reads',
    ]) {
      await expect(asRole(testEnv.contentDatabaseUrl, `DELETE FROM ${table} WHERE false`)).resolves.toBeDefined();
    }
  });

  it.each([
    'content.listings',
    'content.dm_conversations',
    'content.dm_messages',
    'content.dm_reads',
    'content.matches',
    'content.match_requests',
    'content.rides',
    'content.ride_requests',
    'content.ride_chat_messages',
    'content.ride_chat_reads',
    'content.notifications',
    'content.notification_settings',
  ])(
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

describe('Sports responses (real sessions, Postgres)', () => {
  const ENROLLMENT = /[A-Z]\d{2}[A-Z]{3,5}\d{4}/;
  const EMAIL = /[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i;
  const UNKNOWN = '00000000-0000-4000-8000-000000000000';
  const PLAYER = { oid: 'oid-student-0002', preferred_username: 'E24BBAU0332@bennett.edu.in', name: 'Riya Kapoor' };
  const OTHER = { oid: 'oid-student-0003', preferred_username: 'E22CSEU0451@bennett.edu.in', name: 'Aarav Sharma' };

  it('never carry an enrollment number, an email, an account or author id, or an enrollment key', async () => {
    const organizer = await h.signUpActive(STUDENT);
    const player = await h.signUpActive(PLAYER);
    const other = await h.signUpActive(OTHER);
    const staff = await h.signUpActive(STAFF);
    const { rows } = await h.ownerPool.query<{ id: string; author_id: string }>(
      'SELECT a.id, l.author_id FROM identity.accounts a JOIN identity.author_links l ON l.account_id = a.id',
    );
    const ids = rows.flatMap((r) => [r.id, r.author_id]);
    expect(ids).toHaveLength(8);

    const bodies: string[] = [];
    const record = (res: request.Response) => {
      bodies.push(res.text);
      return res;
    };
    const get = async (path: string, token: string) => record(await h.get(path, token));
    const post = async (path: string, token: string, body: object = {}) => record(await h.post(path, token).send(body));
    const startsAt = new Date(NOW.getTime() + 24 * 60 * 60 * 1000).toISOString();
    const input = { sport: 'Cricket', startsAt, playersTotal: 3, playersAlreadyIn: 1 };

    const created = await post('/api/sports/matches', organizer, input);
    expect(created.status).toBe(201);
    const matchId = created.body.id as string;
    expect((await post('/api/sports/matches', organizer, { ...input, sport: 'Nope' })).status).toBe(400);
    expect((await post('/api/sports/matches', staff, input)).status).toBe(201); // staff can organize
    await get('/api/sports/matches', organizer);
    await get('/api/sports/matches', player);
    const joined = await post(`/api/sports/matches/${matchId}/requests`, player);
    expect(joined.status).toBe(200);
    const cid = joined.body.conversationId as string;
    expect((await post(`/api/sports/matches/${matchId}/requests`, player)).body.conversationId).toBe(cid); // idempotent
    expect((await post(`/api/sports/matches/${matchId}/requests`, organizer)).status).toBe(403);
    expect((await post(`/api/sports/matches/${UNKNOWN}/requests`, player)).status).toBe(404);
    expect((await post(`/api/sports/matches/${matchId}/requests`, staff)).status).toBe(200); // staff can join
    expect((await post(`/api/sports/matches/${matchId}/conversation`, other)).status).toBe(200);
    expect((await post(`/api/sports/matches/${matchId}/conversation`, organizer)).status).toBe(403);
    expect((await post(`/api/messages/${cid}/messages`, player, { text: 'Can I join?' })).status).toBe(201);
    const asOrganizer = await get(`/api/messages/${cid}`, organizer);
    const requestId = asOrganizer.body.subject.request.id as string;
    await get(`/api/messages/${cid}`, player);
    await get(`/api/messages/${cid}/messages`, organizer);
    expect((await post(`/api/sports/requests/${requestId}/accept`, player)).status).toBe(404);
    expect((await post(`/api/sports/requests/${requestId}/withdraw`, organizer)).status).toBe(404);
    expect((await post(`/api/sports/requests/${requestId}/decline`, organizer)).status).toBe(204);
    expect((await post(`/api/sports/requests/${requestId}/accept`, organizer)).status).toBe(409);
    expect((await post(`/api/sports/matches/${matchId}/requests`, player)).status).toBe(200); // ask again
    expect((await post(`/api/sports/requests/${requestId}/withdraw`, player)).status).toBe(204);
    expect((await post(`/api/sports/matches/${matchId}/requests`, player)).status).toBe(200);
    expect((await post(`/api/sports/requests/${requestId}/accept`, organizer)).status).toBe(204);
    for (const token of [organizer, player, other, staff]) {
      await get('/api/sports/matches', token);
      await get('/api/sports/mine', token);
      const inbox = (await h.get('/api/messages', token)).body as Array<{ subject: { kind: string } }>;
      // Every DM here is about a match (Buy & Sell DMs show enrollment numbers by design).
      expect(inbox.every((c) => c.subject.kind === 'match')).toBe(true);
      bodies.push(JSON.stringify(inbox));
    }

    expect(bodies.length).toBeGreaterThan(30);
    const all = bodies.join('\n');
    expect(all).toContain('Ansh'); // sanity: first names are shown
    expect(all).not.toMatch(ENROLLMENT);
    expect(all).not.toMatch(EMAIL);
    expect(all).not.toMatch(/enrollment|accountId|account_id|authorId|author_id/i);
    for (const id of ids) expect(all).not.toContain(id);
  });
});

describe('Rides responses (real sessions, Postgres)', () => {
  const ENROLLMENT = /[A-Z]\d{2}[A-Z]{3,5}\d{4}/;
  const EMAIL = /[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i;
  const UNKNOWN = '00000000-0000-4000-8000-000000000000';
  const RIDER = { oid: 'oid-student-0002', preferred_username: 'E24BBAU0332@bennett.edu.in', name: 'Riya Kapoor' };
  const OTHER = { oid: 'oid-student-0003', preferred_username: 'E22CSEU0451@bennett.edu.in', name: 'Aarav Sharma' };
  const LATE = { oid: 'oid-student-0004', preferred_username: 'E21ECEU0213@bennett.edu.in', name: 'Meera Iyer' };

  it('never carry an enrollment number, an email, an account or author id, or an enrollment key', async () => {
    const owner = await h.signUpActive(STUDENT);
    const rider = await h.signUpActive(RIDER);
    const other = await h.signUpActive(OTHER);
    const late = await h.signUpActive(LATE);
    const staff = await h.signUpActive(STAFF);
    const { rows } = await h.ownerPool.query<{ id: string; author_id: string }>(
      'SELECT a.id, l.author_id FROM identity.accounts a JOIN identity.author_links l ON l.account_id = a.id',
    );
    const ids = rows.flatMap((r) => [r.id, r.author_id]);
    expect(ids).toHaveLength(10);

    const bodies: string[] = [];
    const record = (res: request.Response) => {
      bodies.push(res.text);
      return res;
    };
    const get = async (path: string, token: string) => record(await h.get(path, token));
    const post = async (path: string, token: string, body: object = {}) => record(await h.post(path, token).send(body));
    const departAt = new Date(NOW.getTime() + 24 * 60 * 60 * 1000).toISOString();
    const input = { direction: 'leaving', destination: 'IGI Airport, T3', departAt, seatsTotal: 3, note: 'Small bags' };

    const created = await post('/api/rides', owner, input);
    expect(created.status).toBe(201);
    const rideId = created.body.id as string;
    expect((await post('/api/rides', owner, { ...input, seatsTotal: 9 })).status).toBe(400);
    expect((await post('/api/rides', staff, input)).status).toBe(201); // staff can offer rides
    await get('/api/rides', owner);
    await get(`/api/rides/${rideId}`, rider);
    expect((await get(`/api/rides/${UNKNOWN}`, rider)).status).toBe(404);
    const asked = await post(`/api/rides/${rideId}/requests`, rider);
    expect(asked.status).toBe(200);
    const cid = asked.body.conversationId as string;
    expect((await post(`/api/rides/${rideId}/requests`, rider)).body.conversationId).toBe(cid); // idempotent
    expect((await post(`/api/rides/${rideId}/requests`, owner)).status).toBe(403);
    expect((await post(`/api/rides/${UNKNOWN}/requests`, rider)).status).toBe(404);
    const staffAsked = await post(`/api/rides/${rideId}/requests`, staff); // staff can ask for a seat
    expect(staffAsked.status).toBe(200);
    const lateAsked = await post(`/api/rides/${rideId}/requests`, late);
    expect((await post(`/api/messages/${cid}/messages`, rider, { text: 'Can I take a seat?' })).status).toBe(201);
    const asOwner = await get(`/api/messages/${cid}`, owner);
    const requestId = asOwner.body.subject.request.id as string;
    await get(`/api/messages/${cid}`, rider);
    await get(`/api/messages/${cid}/messages`, owner);
    expect((await post(`/api/rides/requests/${requestId}/accept`, rider)).status).toBe(404);
    expect((await post(`/api/rides/requests/${requestId}/withdraw`, owner)).status).toBe(404);
    expect((await post(`/api/rides/requests/${requestId}/decline`, owner)).status).toBe(204);
    expect((await post(`/api/rides/requests/${requestId}/accept`, owner)).status).toBe(409);
    expect((await post(`/api/rides/${rideId}/requests`, rider)).status).toBe(200); // ask again
    expect((await post(`/api/rides/requests/${requestId}/withdraw`, rider)).status).toBe(204);
    expect((await post(`/api/rides/${rideId}/requests`, rider)).status).toBe(200);
    expect((await post(`/api/rides/requests/${requestId}/accept`, owner)).status).toBe(204);
    const staffDm = await get(`/api/messages/${staffAsked.body.conversationId}`, owner);
    const staffRequest = staffDm.body.subject.request.id as string;
    expect((await post(`/api/rides/requests/${staffRequest}/accept`, owner)).status).toBe(204); // last seat: full
    expect((await post(`/api/rides/${rideId}/requests`, other)).status).toBe(409);
    const lateCid = lateAsked.body.conversationId as string;
    expect((await post(`/api/messages/${lateCid}/messages`, late, { text: 'Still room?' })).status).toBe(409);
    await get(`/api/messages/${lateCid}`, late);
    // Leave: refusals, then the rider gives the seat back (full → open).
    // The group chat, then refusals, then the rider gives the seat back.
    expect((await post(`/api/rides/${rideId}/chat/messages`, rider, { text: 'On my way' })).status).toBe(201);
    for (const token of [owner, rider, staff]) {
      expect((await get(`/api/rides/${rideId}/chat`, token)).status).toBe(200);
      await get(`/api/rides/${rideId}/chat/messages`, token);
      await get('/api/rides/chats', token);
    }
    expect((await get(`/api/rides/${rideId}/chat`, late)).status).toBe(404);
    expect((await post(`/api/rides/${UNKNOWN}/leave`, rider)).status).toBe(404);
    expect((await post(`/api/rides/${rideId}/leave`, late)).status).toBe(409);
    expect((await post(`/api/rides/${rideId}/leave`, rider)).status).toBe(204);
    expect((await get(`/api/rides/${rideId}`, rider)).body.status).toBe('open');
    await get(`/api/messages/${cid}`, rider);
    await get(`/api/messages/${lateCid}`, late);
    // The host leaves: staff (accepted first now) becomes the host.
    expect((await post(`/api/rides/${rideId}/leave`, owner)).status).toBe(204);
    for (const token of [owner, rider, other, late, staff]) {
      await get('/api/rides/chats', token);
      await get(`/api/rides/${rideId}/chat`, token);
      await get('/api/rides', token);
      await get('/api/rides/mine', token);
      await get(`/api/rides/${rideId}`, token);
      const inbox = (await h.get('/api/messages', token)).body as Array<{ subject: { kind: string } }>;
      expect(inbox.every((c) => c.subject.kind === 'ride')).toBe(true);
      bodies.push(JSON.stringify(inbox));
    }

    expect(bodies.length).toBeGreaterThan(30);
    const all = bodies.join('\n');
    expect(all).toContain('Ansh'); // sanity: first names are shown
    expect(all).toContain('Riya');
    expect(all).not.toMatch(ENROLLMENT);
    expect(all).not.toMatch(EMAIL);
    expect(all).not.toMatch(/enrollment|accountId|account_id|authorId|author_id/i);
    for (const id of ids) expect(all).not.toContain(id);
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

  it('sessions, sign-in flows and rate limits hold no token, email or oid', async () => {
    const { token } = await h.signIn(STUDENT);
    await h.start(); // leaves a flow in progress
    const dump = async (table: string) =>
      (await h.ownerPool.query(`SELECT row_to_json(t)::text AS j FROM ${table} t`)).rows.map((r) => r.j as string).join('\n');
    const all = [await dump('identity.sessions'), await dump('identity.sign_in_flows'), await dump('identity.rate_limits')].join('\n');
    expect(all).toContain('auth_start'); // the tables were not empty
    expect(all).not.toContain(token!);
    expect(all.toLowerCase()).not.toContain('bennett.edu.in');
    expect(all).not.toContain(STUDENT.oid);
  });

  it('rate-limit keys never contain the IP or the account id', async () => {
    const token = await h.signUpActive();
    const accountId = (await h.ownerPool.query('SELECT id FROM identity.accounts')).rows[0].id as string;
    await h
      .post('/api/feed/posts', token)
      .send({ flair: 'question', text: 'Is the library open on Sunday?', anonymous: true })
      .expect(201);

    const keys = (await h.ownerPool.query('SELECT key FROM identity.rate_limits ORDER BY key')).rows.map((r) => r.key as string);
    expect(keys.map((k) => k.replace(/[0-9a-f]{64}$/, '<hash>'))).toEqual([
      'rl:auth_callback:ip:<hash>',
      'rl:auth_start:ip:<hash>',
      'rl:feed-post:acct:<hash>',
    ]);
    for (const key of keys) {
      expect(key).not.toContain('127.0.0.1');
      expect(key).not.toContain(accountId);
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

    // pino adds the machine's name ("hostname"); a laptop called e.g. "Anshs-MacBook-Air" is not user data.
    const out = h.logLines.map((l) => l.replace(/"hostname":"[^"]*"/, '')).join('\n');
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
