import { authSession, DEFAULT_NOTIFICATION_SETTINGS, notification } from '@circle/shared';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runAdminRemove } from '../src/db/adminRemove';
import { seedDevAccounts } from '../src/db/devSeed';
import type { AccountRef } from '../src/modules/accounts';
import { NOTIFICATION_TTL_MS, SWEEP_EVERY_MS } from '../src/modules/notifications/service';
import { testEnv } from './env';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

/** The bell, "New posts ↑" and admin remove on Postgres (circle_content). */
let h: Harness;
let refs: AccountRef[];
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(async () => {
  await h.reset();
  refs = await seedDevAccounts(h.accounts);
});
afterAll(() => h.close());

const KABIR = 'E23BBAU0107';
const AARAV = 'E22CSEU0451';
const MEERA = 'E21ECEU0213';
const RIYA = 'E24BBAU0332';
const HOUR_MS = 3_600_000;
const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });
const viewer = (enrollment: string) => refs.find((r) => r.enrollment === enrollment)!;
const newPost = async (text = 'Library hours?') =>
  (await h.services.feed.create(viewer(KABIR), { flair: 'question', text, anonymous: true })).id;
const answer = (replyToId: string | null = null) => ({ replyToId, text: 'Same question', anonymous: true });
const bell = async (enrollment: string) =>
  notification.array().parse((await request(h.app).get('/api/notifications').set(as(enrollment)).expect(200)).body);

describe('notifications on Postgres', () => {
  it('group chat messages collapse into one unread item per chat, even when they arrive together', async () => {
    const ride = await h.services.rides.create(viewer(KABIR), {
      direction: 'leaving', destination: 'IGI Airport, T3', departAt: new Date(NOW.getTime() + 48 * HOUR_MS).toISOString(), seatsTotal: 4,
    });
    const group = { kind: 'ride', rideId: ride.id, subject: { kind: 'ride', destination: 'IGI Airport, T3', departAt: new Date(ride.departAt) } } as const;
    const message = () =>
      h.services.notifications.groupMessage({ group, memberAuthorIds: [viewer(KABIR).authorId, viewer(AARAV).authorId], senderAuthorId: viewer(KABIR).authorId });
    await Promise.all([message(), message(), message()]);
    expect((await bell(AARAV)).map((n) => [n.kind, n.title, n.href])).toEqual([
      ['group_message', '3 new messages in a group chat', `/rides/${ride.id}/chat`],
    ]);
    expect(await bell(KABIR)).toEqual([]);
    // Read, then a new message: a fresh item; the read one keeps its count.
    await request(h.app).post('/api/notifications/read').set(as(AARAV)).expect(204);
    h.clock.advance(60_000);
    await message();
    expect((await bell(AARAV)).map((n) => [n.title, n.read])).toEqual([
      ['New message in a group chat', false],
      ['3 new messages in a group chat', true],
    ]);
  });

  it("leaving a group chat deletes only that person's items about it, through circle_content", async () => {
    const ride = await h.services.rides.create(viewer(KABIR), {
      direction: 'leaving', destination: 'IGI Airport, T3', departAt: new Date(NOW.getTime() + 48 * HOUR_MS).toISOString(), seatsTotal: 4,
    });
    const other = await h.services.rides.create(viewer(KABIR), {
      direction: 'leaving', destination: 'Noida Sector 18', departAt: new Date(NOW.getTime() + 48 * HOUR_MS).toISOString(), seatsTotal: 4,
    });
    const groupOf = (id: string) => ({ kind: 'ride', rideId: id, subject: { kind: 'ride', destination: 'IGI Airport, T3', departAt: new Date(ride.departAt) } }) as const;
    const members = [viewer(AARAV).authorId, viewer(MEERA).authorId];
    for (const id of [ride.id, other.id]) {
      await h.services.notifications.groupMessage({ group: groupOf(id), memberAuthorIds: members, senderAuthorId: viewer(KABIR).authorId });
    }
    await h.services.notifications.leftGroupChat(viewer(AARAV).authorId, { kind: 'ride', rideId: ride.id });
    expect((await bell(AARAV)).map((n) => n.href)).toEqual([`/rides/${other.id}/chat`]);
    expect((await bell(MEERA)).map((n) => n.href).sort()).toEqual([`/rides/${other.id}/chat`, `/rides/${ride.id}/chat`].sort());
  });

  it('replies ring the right bell; marking read; removed posts drop out', async () => {
    const postId = await newPost();
    const replies = `/api/feed/posts/${postId}/replies`;
    const top = await request(h.app).post(replies).set(as(AARAV)).send(answer()).expect(201);
    await request(h.app).post(replies).set(as(MEERA)).send(answer(top.body.id)).expect(201);
    await request(h.app).post(replies).set(as(KABIR)).send(answer()).expect(201);

    expect((await bell(KABIR)).map((n) => [n.kind, n.href, n.read])).toEqual([['reply_to_post', `/post/${postId}`, false]]);
    expect((await bell(AARAV)).map((n) => n.kind)).toEqual(['reply_to_reply']);
    await request(h.app).post('/api/notifications/read').set(as(KABIR)).expect(204);
    expect((await bell(KABIR)).map((n) => n.read)).toEqual([true]);
    expect((await bell(AARAV)).map((n) => n.read)).toEqual([false]);

    // Stored by author id only, never with reply text; reply kinds keep no title or body.
    const { rows } = await h.ownerPool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'content' AND table_name = 'notifications'`,
    );
    expect(rows.map((r) => r.column_name).sort()).toEqual(
      ['body', 'conversation_id', 'created_at', 'id', 'kind', 'match_id', 'message_count', 'post_id', 'read_at', 'recipient_author_id', 'reply_id', 'ride_id', 'title'].sort(),
    );
    const stored = await h.ownerPool.query(`SELECT title, body, conversation_id FROM content.notifications`);
    expect(stored.rows).toEqual([
      { title: null, body: null, conversation_id: null },
      { title: null, body: null, conversation_id: null },
    ]);

    await h.services.feed.remove(viewer(KABIR), postId);
    expect(await bell(KABIR)).toEqual([]);
    expect(await bell(AARAV)).toEqual([]);
  });

  it('creates poll_ended once, even when lists race', async () => {
    // The harness clock is fixed, so the poll goes in already ended.
    const post = await h.repos.feed.insert({
      authorId: viewer(KABIR).authorId,
      anonymous: true,
      flair: 'food',
      text: 'Best mess day?',
      hotScore: 0,
      createdAt: new Date(NOW.getTime() - 2 * 86_400_000),
    });
    await h.repos.polls.create(post.id, ['Mon', 'Sun'], new Date(NOW.getTime() - 86_400_000));
    const lists = await Promise.all([1, 2, 3].map(() => bell(KABIR)));
    for (const list of lists) {
      expect(list).toEqual([expect.objectContaining({ kind: 'poll_ended', createdAt: new Date(NOW.getTime() - 86_400_000).toISOString() })]);
    }
    const { rows } = await h.ownerPool.query(`SELECT count(*)::int AS n FROM content.notifications WHERE kind = 'poll_ended'`);
    expect(rows[0].n).toBe(1);
  });

  it('circle_content can read, insert, mark read and delete (expiry), but never rewrite a notification', async () => {
    const postId = await newPost();
    await request(h.app).post(`/api/feed/posts/${postId}/replies`).set(as(AARAV)).send(answer()).expect(201);
    const asContent = async (sql: string) => {
      const client = new pg.Client({ connectionString: testEnv.contentDatabaseUrl });
      await client.connect();
      try {
        return await client.query(sql);
      } finally {
        await client.end();
      }
    };
    await expect(asContent(`UPDATE content.notifications SET kind = 'poll_ended'`)).rejects.toMatchObject({ code: '42501' });
    await expect(asContent(`UPDATE content.notifications SET body = 'x'`)).rejects.toMatchObject({ code: '42501' });
    expect((await asContent(`UPDATE content.notifications SET read_at = now()`)).rowCount).toBe(1);
    await expect(asContent('DELETE FROM content.notification_settings')).rejects.toMatchObject({ code: '42501' });
    expect((await asContent('DELETE FROM content.notifications')).rowCount).toBe(1);
  });

  it('counts new posts and admin-removes posts and replies', async () => {
    const since = new Date(NOW.getTime() - 1).toISOString();
    const postId = await newPost();
    const reply = await request(h.app).post(`/api/feed/posts/${postId}/replies`).set(as(AARAV)).send(answer()).expect(201);
    const count = (q: string) => request(h.app).get(`/api/feed/posts/new-count?${q}`).set(as(AARAV)).expect(200);
    expect((await count(`since=${since}`)).body).toEqual({ count: 1 });
    expect((await count(`since=${since}&flair=food`)).body).toEqual({ count: 0 });
    expect((await count(`since=${NOW.toISOString()}`)).body).toEqual({ count: 0 });

    expect(await runAdminRemove(h.services, { target: 'reply', postId, replyId: reply.body.id })).toMatchObject({ ok: true });
    expect(await runAdminRemove(h.services, { target: 'post', postId })).toEqual({ ok: true, message: `Removed post ${postId}.` });
    expect(await runAdminRemove(h.services, { target: 'post', postId })).toMatchObject({ ok: false });
    expect((await count(`since=${since}`)).body).toEqual({ count: 0 });
    const { rows } = await h.ownerPool.query('SELECT status FROM content.replies WHERE id = $1', [reply.body.id]);
    expect(rows[0].status).toBe('removed');
  });
});


describe('bell v2 on Postgres', () => {
  const api = (method: 'get' | 'post' | 'put' | 'delete', path: string, who: string) => request(h.app)[method](path).set(as(who));
  /** Stored rows by kind (the clock is fixed, so they share created_at). */
  const stored = async (enrollment: string) =>
    (
      await h.ownerPool.query<{ kind: string; title: string | null; body: string | null }>(
        'SELECT kind, title, body FROM content.notifications WHERE recipient_author_id = $1 ORDER BY kind',
        [viewer(enrollment).authorId],
      )
    ).rows;

  it('upvotes, DM messages, seat decisions (auto-declines too) and claims ring the right people', async () => {
    const postId = await newPost('Library hours?');
    await api('put', `/api/feed/posts/${postId}/upvote`, AARAV).expect(200);
    await api('put', `/api/feed/posts/${postId}/upvote`, AARAV).expect(200); // already on
    const departAt = new Date(NOW.getTime() + 24 * HOUR_MS).toISOString();
    const ride = (
      await api('post', '/api/rides', KABIR).send({ direction: 'leaving', destination: 'Pari Chowk', departAt, seatsTotal: 2 }).expect(201)
    ).body;
    const riyaDm = (await api('post', `/api/rides/${ride.id}/requests`, RIYA).expect(200)).body.conversationId as string;
    const meeraDm = (await api('post', `/api/rides/${ride.id}/requests`, MEERA).expect(200)).body.conversationId as string;
    await api('post', `/api/messages/${riyaDm}/messages`, RIYA).send({ text: 'Hi Kabir' }).expect(201);
    const requestId = (await api('get', `/api/messages/${riyaDm}`, KABIR).expect(200)).body.subject.request.id as string;
    await api('post', `/api/rides/requests/${requestId}/accept`, KABIR).expect(204);
    const item = (
      await api('post', '/api/lost/items', KABIR)
        .send({ kind: 'found', what: 'Blue bottle', where: 'Library', when: NOW.toISOString(), anonymous: true })
        .expect(201)
    ).body;
    await api('post', `/api/lost/items/${item.id}/conversation`, AARAV).send({}).expect(200);

    const body = 'Pari Chowk · Mon 16 Nov, 3:30 pm';
    expect(await stored(KABIR)).toEqual([
      { kind: 'dm_message', title: 'New message', body },
      { kind: 'lost_claim', title: 'Someone says this is theirs', body: 'Blue bottle' },
      { kind: 'post_upvoted', title: null, body: null },
      { kind: 'ride_request', title: 'Someone asked for a seat', body },
      { kind: 'ride_request', title: 'Someone asked for a seat', body },
    ]);
    expect(await stored(RIYA)).toEqual([{ kind: 'ride_accepted', title: 'Your seat is confirmed', body }]);
    expect(await stored(MEERA)).toEqual([{ kind: 'ride_declined', title: 'Your seat request was declined', body }]);
    expect(await stored(AARAV)).toEqual([]);
    expect((await bell(MEERA)).map((n) => n.href)).toEqual([`/messages/${meeraDm}`]);
    expect((await bell(KABIR)).map((n) => n.kind).sort()).toEqual(
      ['dm_message', 'lost_claim', 'post_upvoted', 'ride_request', 'ride_request'].sort(),
    );
  });

  it('a DM kind needs its conversation, title and body; a post kind keeps none (shape check)', async () => {
    const postId = await newPost();
    const insert = (kind: string, title: string | null) =>
      h.ownerPool.query(
        `INSERT INTO content.notifications (recipient_author_id, kind, post_id, title, body, created_at) VALUES ($1, $2, $3, $4, $4, now())`,
        [viewer(KABIR).authorId, kind, postId, title],
      );
    await expect(insert('dm_message', null)).rejects.toThrow(/notifications_shape_check/);
    await expect(insert('post_upvoted', 'x')).rejects.toThrow(/notifications_shape_check/);
    await expect(insert('nope', null)).rejects.toThrow(/notifications_kind_check/);
    await insert('post_upvoted', null);
  });

  it('settings: defaults, partial PUT merged in jsonb, and a switched-off group creates nothing', async () => {
    const settings = (who: string) => api('get', '/api/me/notification-settings', who).expect(200);
    expect((await settings(KABIR)).body).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
    await api('put', '/api/me/notification-settings', KABIR).send({ upvotes: false }).expect(200);
    const put = await api('put', '/api/me/notification-settings', KABIR).send({ replies: false }).expect(200);
    expect(put.body).toEqual({ ...DEFAULT_NOTIFICATION_SETTINGS, upvotes: false, replies: false });
    expect((await settings(KABIR)).body).toEqual(put.body);
    await api('put', '/api/me/notification-settings', KABIR).send({ replies: 'off' }).expect(400);
    const { rows } = await h.ownerPool.query('SELECT settings FROM content.notification_settings');
    expect(rows).toEqual([{ settings: { upvotes: false, replies: false } }]);

    const postId = await newPost();
    await api('put', `/api/feed/posts/${postId}/upvote`, AARAV).expect(200);
    await api('post', `/api/feed/posts/${postId}/replies`, AARAV).send(answer()).expect(201);
    expect(await bell(KABIR)).toEqual([]);
  });

  it('expires my old items when I list, and everyone else’s in the hourly sweep', async () => {
    const postId = await newPost();
    const insertAt = (who: string, at: Date) =>
      h.ownerPool.query(
        `INSERT INTO content.notifications (recipient_author_id, kind, post_id, created_at) VALUES ($1, 'post_upvoted', $2, $3)`,
        [viewer(who).authorId, postId, at],
      );
    const expired = new Date(NOW.getTime() - NOTIFICATION_TTL_MS);
    await insertAt(KABIR, expired);
    await insertAt(KABIR, new Date(expired.getTime() + 1));
    await insertAt(MEERA, expired);
    expect((await bell(KABIR)).map((n) => n.createdAt)).toEqual([new Date(expired.getTime() + 1).toISOString()]);
    expect(await stored(KABIR)).toHaveLength(1);
    expect(await stored(MEERA)).toHaveLength(1);

    // The sweep runs when a notification is created, once the last sweep is an hour old.
    h.clock.advance(SWEEP_EVERY_MS);
    await api('put', `/api/feed/posts/${postId}/upvote`, AARAV).expect(200);
    expect(await stored(MEERA)).toEqual([]);
    expect(await stored(KABIR)).toHaveLength(1); // only the new one: the older one expired as well
  });

  it('visibility: PUT stores it on the account and the session returns it', async () => {
    const put = await api('put', '/api/me/visibility', KABIR).send({ year: false }).expect(200);
    expect(put.body.visibility).toEqual({ course: true, year: false, interests: false });
    const session = authSession.parse((await api('get', '/api/auth/session', KABIR).expect(200)).body);
    expect(session).toMatchObject({ status: 'active', me: { visibility: { course: true, year: false, interests: false } } });
    const { rows } = await h.ownerPool.query('SELECT visibility FROM identity.accounts WHERE id = $1', [viewer(KABIR).accountId]);
    expect(rows[0].visibility).toEqual({ course: true, year: false, interests: false });
    await api('put', '/api/me/visibility', KABIR).send({ course: 1 }).expect(400);
  });
});
