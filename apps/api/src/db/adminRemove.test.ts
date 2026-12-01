import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, type Harness } from '../testing/harness';
import type { Viewer } from '../modules/auth';
import { parseAdminRemoveArgs, runAdminRemove } from './adminRemove';

const POST = '11111111-1111-4111-8111-111111111111';
const REPLY = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

describe('admin remove arguments', () => {
  it('parses post <id> and reply <postId> <replyId>', () => {
    expect(parseAdminRemoveArgs(['post', POST])).toEqual({ target: 'post', postId: POST });
    expect(parseAdminRemoveArgs(['reply', POST, REPLY])).toEqual({ target: 'reply', postId: POST, replyId: REPLY });
  });

  it.each([[[]], [['post']], [['post', 'nope']], [['post', POST, REPLY]], [['reply', POST]], [['reply', POST, 'x']], [['user', POST]]])(
    'refuses %j',
    (args) => {
      expect(parseAdminRemoveArgs(args)).toBeNull();
    },
  );
});

describe('admin remove command', () => {
  let h: Harness;
  let kabir: Viewer, aarav: Viewer;
  beforeEach(async () => {
    h = await createHarness();
    [kabir, aarav] = [KABIR, AARAV].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [Viewer, Viewer];
  });
  afterEach(() => h.close());

  it('removes a post or a reply and prints only its id', async () => {
    const post = await h.services.feed.create(kabir, { flair: 'rant', text: 'harmful', anonymous: false });
    const reply = await h.services.threads.create(aarav, post.id, { replyToId: null, text: 'also harmful', anonymous: false });

    expect(await runAdminRemove(h.services, { target: 'reply', postId: post.id, replyId: reply.id })).toEqual({
      ok: true,
      message: `Removed reply ${reply.id}.`,
    });
    expect(await runAdminRemove(h.services, { target: 'post', postId: post.id })).toEqual({ ok: true, message: `Removed post ${post.id}.` });
    expect(await runAdminRemove(h.services, { target: 'post', postId: post.id })).toEqual({
      ok: false,
      message: `The post ${post.id} is already removed.`,
    });
    expect(await runAdminRemove(h.services, { target: 'post', postId: UNKNOWN })).toEqual({ ok: false, message: `No post ${UNKNOWN}.` });
    expect(await runAdminRemove(h.services, { target: 'reply', postId: post.id, replyId: UNKNOWN })).toEqual({
      ok: false,
      message: `No reply ${UNKNOWN} in post ${post.id}.`,
    });
    await expect(h.services.feed.get(aarav, post.id)).rejects.toMatchObject({ code: 'not_found' });
  });
});
