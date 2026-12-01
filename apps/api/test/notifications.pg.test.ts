import { notification } from '@circle/shared';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runAdminRemove } from '../src/db/adminRemove';
import { seedDevAccounts } from '../src/db/devSeed';
import type { AccountRef } from '../src/modules/accounts';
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
const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });
const viewer = (enrollment: string) => refs.find((r) => r.enrollment === enrollment)!;
const newPost = async (text = 'Library hours?') =>
  (await h.services.feed.create(viewer(KABIR), { flair: 'question', text, anonymous: true })).id;
const answer = (replyToId: string | null = null) => ({ replyToId, text: 'Same question', anonymous: true });
const bell = async (enrollment: string) =>
  notification.array().parse((await request(h.app).get('/api/notifications').set(as(enrollment)).expect(200)).body);

describe('notifications on Postgres', () => {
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

    // Stored by author id only, never with reply text.
    const { rows } = await h.ownerPool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'content' AND table_name = 'notifications'`,
    );
    expect(rows.map((r) => r.column_name).sort()).toEqual(
      ['created_at', 'id', 'kind', 'post_id', 'read_at', 'recipient_author_id', 'reply_id'].sort(),
    );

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

  it('circle_content can read, insert and mark read, but never delete or rewrite a notification', async () => {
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
    await expect(asContent('DELETE FROM content.notifications')).rejects.toMatchObject({ code: '42501' });
    await expect(asContent(`UPDATE content.notifications SET kind = 'poll_ended'`)).rejects.toMatchObject({ code: '42501' });
    expect((await asContent(`UPDATE content.notifications SET read_at = now()`)).rowCount).toBe(1);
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
