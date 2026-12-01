import { post, type CreatePostInput } from '@circle/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import type { AccountRef } from '../src/modules/accounts';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

/** Polls end to end on Postgres (circle_content): post + poll in one transaction, one vote per person. */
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
const viewer = (enrollment: string) => refs.find((r) => r.enrollment === enrollment)!;
const pollPost = (overrides: Partial<CreatePostInput> = {}): CreatePostInput => ({
  flair: 'food',
  text: 'Best mess day?',
  anonymous: true,
  pollOptions: ['Monday', 'Sunday'],
  ...overrides,
});
const count = async (table: string) => (await h.ownerPool.query(`SELECT count(*)::int AS n FROM content.${table}`)).rows[0].n as number;

describe('polls on Postgres', () => {
  it('creates the post and its poll together, ending pollDays later', async () => {
    const res = await h.post('/api/feed/posts').set(as(KABIR)).send(pollPost({ pollDays: 7 })).expect(201);
    const p = post.parse(res.body);
    expect(p.poll).toMatchObject({ status: 'not_voted', totalVotes: 0, endsAt: new Date(NOW.getTime() + 7 * 86_400_000).toISOString() });
    expect(p.poll?.options.map((o) => o.label)).toEqual(['Monday', 'Sunday']);
  });

  it('rolls the post back when its poll cannot be stored', async () => {
    // Past the API's validation, straight to the service: the option breaks the label CHECK.
    await expect(h.services.feed.create(viewer(KABIR), pollPost({ pollOptions: ['ok', 'x'.repeat(61)] }))).rejects.toThrow(
      /poll_options_label_check/,
    );
    expect(await count('posts')).toBe(0);
    expect(await count('polls')).toBe(0);
  });

  it('counts two parallel votes by the same person once', async () => {
    const p = (await h.post('/api/feed/posts').set(as(KABIR)).send(pollPost()).expect(201)).body;
    const [monday, sunday] = p.poll.options.map((o: { id: string }) => o.id);
    const results = await Promise.all(
      [monday, sunday, monday].map((optionId) => request(h.app).post(`/api/feed/posts/${p.id}/vote`).set(as(AARAV)).send({ optionId })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await count('poll_votes')).toBe(1);
    const { rows } = await h.ownerPool.query<{ votes: number }>('SELECT votes FROM content.poll_options WHERE post_id = $1', [p.id]);
    expect(rows.reduce((sum, r) => sum + r.votes, 0)).toBe(1);
    const mine = post.parse((await h.get(`/api/feed/posts/${p.id}`).set(as(AARAV))).body).poll;
    expect(mine).toMatchObject({ status: 'voted', totalVotes: 1 });
  });

  it('keeps a vote on an option of its own poll', async () => {
    const a = (await h.post('/api/feed/posts').set(as(KABIR)).send(pollPost()).expect(201)).body;
    const b = (await h.post('/api/feed/posts').set(as(KABIR)).send(pollPost()).expect(201)).body;
    await request(h.app).post(`/api/feed/posts/${a.id}/vote`).set(as(AARAV)).send({ optionId: b.poll.options[0].id }).expect(400);
    await expect(
      h.ownerPool.query('INSERT INTO content.poll_votes (post_id, author_id, option_id, created_at) VALUES ($1, $2, $3, now())', [
        a.id,
        viewer(AARAV).authorId,
        b.poll.options[0].id,
      ]),
    ).rejects.toThrow(/poll_votes_post_id_option_id_fkey/);
  });
});
