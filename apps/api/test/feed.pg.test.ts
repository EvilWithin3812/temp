import { feedPage, hotScore, post, type CreatePostInput, type FeedPage } from '@circle/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import type { AccountRef } from '../src/modules/accounts';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';
import { namedAs } from '../src/testing/authors';

/** The feed end to end on Postgres (content through circle_content): paging, search, upvotes, saves. */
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
const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });
const put = (path: string) => request(h.app).put(path);
const del = (path: string) => request(h.app).delete(path);
const viewer = (enrollment: string) => refs.find((r) => r.enrollment === enrollment)!;
const input = (overrides: Partial<CreatePostInput> = {}): CreatePostInput => ({
  flair: 'question',
  text: 'Is the library open on Sunday?',
  anonymous: true,
  ...overrides,
});

async function allPages(sort: 'hot' | 'new', extra = ''): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const qs: string = `sort=${sort}${extra}${cursor ? `&cursor=${cursor}` : ''}`;
    const res = await h.get(`/api/feed/posts?${qs}`).set(as(AARAV)).expect(200);
    const page: FeedPage = feedPage.parse(res.body);
    ids.push(...page.posts.map((p) => p.id));
    cursor = page.nextCursor;
  } while (cursor);
  return ids;
}

describe('feed on Postgres', () => {
  it('creates, pages Hot and New without repeats, and orders like the memory repository', async () => {
    // The harness clock is fixed: every post has the same created_at, so New and Hot tie-break on id.
    const created: string[] = [];
    for (let i = 0; i < 25; i++) created.push((await h.services.feed.create(viewer(KABIR), input({ text: `post ${i}` }))).id);
    // Two upvotes lift one post to the top of Hot.
    const lifted = created[3]!;
    await put(`/api/feed/posts/${lifted}/upvote`).set(as(AARAV)).expect(200);
    await put(`/api/feed/posts/${lifted}/upvote`).set(as('E21ECEU0213')).expect(200);

    const byIdDesc = [...created].sort().reverse();
    expect(await allPages('new')).toEqual(byIdDesc);
    expect(await allPages('hot')).toEqual([lifted, ...byIdDesc.filter((id) => id !== lifted)]);

    const { rows } = await h.ownerPool.query('SELECT hot_score, created_at FROM content.posts WHERE id = $1', [lifted]);
    expect(rows[0].hot_score).toBe(hotScore(2, rows[0].created_at as Date));
  });

  it('round-trips a New cursor at millisecond precision', async () => {
    for (let i = 0; i < 21; i++) {
      await h.ownerPool.query(
        `INSERT INTO content.posts (author_id, anonymous, flair, text, hot_score, created_at)
         VALUES ($1, true, 'rant', $2, 0, $3)`,
        [viewer(KABIR).authorId, `p${i}`, new Date(NOW.getTime() - i * 1001 - 7)],
      );
    }
    const ids = await allPages('new');
    expect(ids).toHaveLength(21);
    expect(new Set(ids).size).toBe(21);
  });

  it('filters by flair and searches text literally, case-insensitively', async () => {
    const f = h.services.feed;
    await f.create(viewer(KABIR), input({ flair: 'food', text: 'Best MAGGI near Block C?' }));
    await f.create(viewer(KABIR), input({ flair: 'rant', text: 'Mess maggi was cold' }));
    await f.create(viewer(KABIR), input({ flair: 'food', text: '100% worth it' }));
    await f.create(viewer(KABIR), input({ flair: 'food', text: 'snake_case_food' }));
    const texts = async (qs: string) =>
      ((await h.get(`/api/feed/posts?sort=new${qs}`).set(as(AARAV))).body as FeedPage).posts.map((p) => p.text).sort();
    expect(await texts('&flair=food')).toEqual(['100% worth it', 'Best MAGGI near Block C?', 'snake_case_food']);
    expect(await texts('&q=maggi')).toEqual(['Best MAGGI near Block C?', 'Mess maggi was cold']);
    expect(await texts('&q=%25')).toEqual(['100% worth it']);
    expect(await texts('&q=_')).toEqual(['snake_case_food']);
    expect(await texts('&q=%5C')).toEqual([]);
  });

  it('counts concurrent upvotes exactly once each, and saves', async () => {
    const id = (await h.post('/api/feed/posts').set(as(KABIR)).send(input({ anonymous: false })).expect(201)).body.id as string;
    await Promise.all([1, 2, 3].map(() => put(`/api/feed/posts/${id}/upvote`).set(as(AARAV)).expect(200)));
    await Promise.all(
      ['E21ECEU0213', 'E24BBAU0332', 'E23MECU0118'].map((e) => put(`/api/feed/posts/${id}/upvote`).set(as(e)).expect(200)),
    );
    const got = post.parse((await h.get(`/api/feed/posts/${id}`).set(as(AARAV))).body);
    expect(got).toMatchObject({ upvotes: 4, upvotedByMe: true, author: namedAs(KABIR) });
    await del(`/api/feed/posts/${id}/upvote`).set(as(AARAV)).expect(200);
    await del(`/api/feed/posts/${id}/upvote`).set(as(AARAV)).expect(200);
    const { rows } = await h.ownerPool.query('SELECT upvotes FROM content.posts WHERE id = $1', [id]);
    expect(rows[0].upvotes).toBe(3);

    await put(`/api/feed/posts/${id}/save`).set(as(AARAV)).expect(200);
    await put(`/api/feed/posts/${id}/save`).set(as(AARAV)).expect(200);
    expect((await h.get('/api/feed/saved').set(as(AARAV))).body).toEqual([expect.objectContaining({ id, savedByMe: true })]);
    expect((await h.get('/api/feed/mine').set(as(KABIR))).body).toEqual([expect.objectContaining({ id, isMine: true })]);

    await del(`/api/feed/posts/${id}`).set(as(KABIR)).expect(204);
    expect((await h.get('/api/feed/saved').set(as(AARAV))).body).toEqual([]);
    expect((await h.get('/api/feed/mine').set(as(KABIR))).body).toEqual([]);
    await h.get(`/api/feed/posts/${id}`).set(as(AARAV)).expect(404);
    const removed = await h.ownerPool.query('SELECT status, removed_at FROM content.posts WHERE id = $1', [id]);
    expect(removed.rows[0]).toMatchObject({ status: 'removed', removed_at: expect.any(Date) });
  });

  it('enforces the post rules in the database', async () => {
    const authorId = viewer(KABIR).authorId;
    const insert = (text: string, status = 'published', removedAt: Date | null = null) =>
      h.ownerPool.query(
        `INSERT INTO content.posts (author_id, anonymous, flair, text, status, hot_score, created_at, removed_at)
         VALUES ($1, true, 'rant', $2, $3, 0, now(), $4)`,
        [authorId, text, status, removedAt],
      );
    await expect(insert('')).rejects.toThrow(/posts_text_check/);
    await expect(insert('x'.repeat(501))).rejects.toThrow(/posts_text_check/);
    await expect(insert('x', 'removed')).rejects.toThrow(/posts_check/);
    await expect(insert('x', 'hidden')).rejects.toThrow(/posts_status_check/);
  });
});
