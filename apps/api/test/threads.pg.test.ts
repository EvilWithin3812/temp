import { reply, type Reply } from '@circle/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDevAccounts } from '../src/db/devSeed';
import type { AccountRef } from '../src/modules/accounts';
import { createHarness, PUBLIC_ORIGIN, type Harness } from './harness';

/** Replies end to end on Postgres (circle_content): always Anonymous under concurrency, flat threads, upvotes, delete. */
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
const OTHERS = ['E22CSEU0451', 'E21ECEU0213', 'E24BBAU0332', 'E23MECU0118', 'E25CSEU0907'];
const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });
const viewer = (enrollment: string) => refs.find((r) => r.enrollment === enrollment)!;
const newPost = async () =>
  (await h.services.feed.create(viewer(KABIR), { flair: 'question', text: 'Library hours?', anonymous: true })).id;
const answer = (replyToId: string | null = null, anonymous = true) => ({ replyToId, text: 'Same question', anonymous });

describe('threads on Postgres', () => {
  it('many anonymous repliers (in parallel) are all just Anonymous; the OP is Anonymous + OP', async () => {
    const postId = await newPost();
    const replies = `/api/feed/posts/${postId}/replies`;
    const first = await Promise.all(
      OTHERS.map((e) => request(h.app).post(replies).set(as(e)).send(answer()).expect(201)),
    );
    // Their replies to each other, also in parallel.
    await Promise.all(
      OTHERS.map((e, i) => request(h.app).post(replies).set(as(e)).send(answer(first[(i + 1) % OTHERS.length]!.body.id)).expect(201)),
    );
    const op = await request(h.app).post(replies).set(as(KABIR)).send(answer()).expect(201);
    expect(op.body).toMatchObject({ author: { kind: 'anonymous' }, isOp: true });

    const res = await h.get(replies).set(as(OTHERS[0]!)).expect(200);
    const list = (res.body as unknown[]).map((r) => reply.parse(r));
    expect(list).toHaveLength(2 * OTHERS.length + 1);
    expect(res.text).not.toMatch(/"label"/);
    for (const r of res.body as Reply[]) {
      expect(r.author).toStrictEqual({ kind: 'anonymous' });
      if (r.replyingTo) expect(r.replyingTo).toStrictEqual({ author: { kind: 'anonymous' }, isOp: false });
    }
    expect(list.filter((r) => r.isOp).map((r) => r.id)).toEqual([op.body.id]);
  });

  it('has no per-thread label table (migration 011 dropped it)', async () => {
    const { rows } = await h.ownerPool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'content' AND table_name LIKE '%label%'",
    );
    expect(rows).toEqual([]);
  });

  it('keeps threads flat, counts, upvotes once each and deletes softly', async () => {
    const postId = await newPost();
    const replies = `/api/feed/posts/${postId}/replies`;
    const top = (await request(h.app).post(replies).set(as(OTHERS[0]!)).send(answer()).expect(201)).body as Reply;
    const child = (await request(h.app).post(replies).set(as(OTHERS[1]!)).send(answer(top.id, false)).expect(201)).body as Reply;
    const grandchild = (await request(h.app).post(replies).set(as(KABIR)).send(answer(child.id)).expect(201)).body as Reply;
    expect(grandchild).toMatchObject({
      parentId: top.id,
      replyingTo: { author: { kind: 'enrollment', enrollment: OTHERS[1] }, isOp: false },
    });

    await Promise.all([1, 2, 3].map(() => request(h.app).put(`${replies}/${top.id}/upvote`).set(as(OTHERS[2]!)).expect(200)));
    await request(h.app).put(`${replies}/${top.id}/upvote`).set(as(OTHERS[3]!)).expect(200);
    await request(h.app).delete(`${replies}/${top.id}/upvote`).set(as(OTHERS[3]!)).expect(200);

    await request(h.app).delete(`${replies}/${top.id}`).set(as(OTHERS[0]!)).expect(204);
    const list = (await h.get(replies).set(as(OTHERS[4]!)).expect(200)).body as Reply[];
    // The harness clock is fixed, so the two children tie on time (then id): check membership only.
    expect(list[0]?.id).toBe(top.id);
    expect(new Set(list.slice(1).map((r) => r.id))).toEqual(new Set([child.id, grandchild.id]));
    expect(list[0]).toMatchObject({ deleted: true, text: '', upvotes: 1, author: { kind: 'anonymous' } });
    await request(h.app).put(`${replies}/${top.id}/upvote`).set(as(OTHERS[4]!)).expect(404);
    expect((await h.get(`/api/feed/posts/${postId}`).set(as(OTHERS[4]!))).body.replyCount).toBe(2);

    const { rows } = await h.ownerPool.query('SELECT status, removed_at, text FROM content.replies WHERE id = $1', [top.id]);
    expect(rows[0]).toMatchObject({ status: 'removed', removed_at: expect.any(Date) });
  });

  it('enforces the reply rules in the database', async () => {
    const postId = await newPost();
    const insert = (text: string, parent: string | null, replyTo: string | null) =>
      h.ownerPool.query(
        `INSERT INTO content.replies (post_id, author_id, anonymous, parent_id, reply_to_id, text, created_at)
         VALUES ($1, $2, true, $3, $4, $5, now())`,
        [postId, viewer(KABIR).authorId, parent, replyTo, text],
      );
    await expect(insert('', null, null)).rejects.toThrow(/replies_text_check/);
    await expect(insert('x'.repeat(501), null, null)).rejects.toThrow(/replies_text_check/);
    const { rows } = await h.ownerPool.query<{ id: string }>(
      `INSERT INTO content.replies (post_id, author_id, anonymous, text, created_at) VALUES ($1, $2, true, 'x', now()) RETURNING id`,
      [postId, viewer(KABIR).authorId],
    );
    await expect(insert('x', rows[0]!.id, null)).rejects.toThrow(/replies_check/);
  });
});
