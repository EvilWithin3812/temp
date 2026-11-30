import {
  conversation,
  LOST_ITEM_MAX_AGE_MS,
  LOST_PHOTO_MAX_BYTES,
  lostItem,
  RESOLVED_LOST_ITEM_VISIBLE_MS,
  type LostItem,
} from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, MEERA, PUBLIC_ORIGIN, RIYA, type Harness } from '../../testing/harness';

const HOUR = 60 * 60 * 1000;

/** A tiny well-formed JPEG carrying an EXIF segment with a GPS position. */
const EXIF_JPEG = Buffer.from([
  0xff, 0xd8,
  0xff, 0xe1, 0x00, 0x0f, ...Buffer.from('Exif\0\0GPS 28N', 'latin1'),
  0xff, 0xdb, 0x00, 0x04, 0x01, 0x02,
  0xff, 0xda, 0x00, 0x04, 0x01, 0x00, 0x12, 0x34,
  0xff, 0xd9,
]);

describe('lost & found API', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  const lostInput = (overrides: Record<string, unknown> = {}) => ({
    kind: 'found',
    what: 'Black earbuds case',
    where: 'Library, 2nd floor stairs',
    when: h.clock.now().toISOString(),
    checkQuestion: 'What sticker is on the back?',
    anonymous: true,
    ...overrides,
  });
  const create = async (as: string, overrides: Record<string, unknown> = {}) => {
    const res = await h.post('/api/lost/items', as, lostInput(overrides));
    expect(res.status).toBe(201);
    return lostItem.parse(res.body);
  };
  const putPhoto = (id: string, as: string, body: Buffer, type = 'image/jpeg') =>
    request(h.app)
      .put(`/api/lost/items/${id}/photo`)
      .set('Origin', PUBLIC_ORIGIN)
      .set('X-Dev-User', as)
      .set('Content-Type', type)
      .send(body);

  it('posts an anonymous found item with free-text place and a check question', async () => {
    const item = await create(KABIR);
    expect(item).toMatchObject({
      kind: 'found',
      where: 'Library, 2nd floor stairs',
      author: { kind: 'anonymous' },
      status: 'open',
      hasPhoto: false,
      isMine: true,
      conversationId: null,
      checkQuestion: 'What sticker is on the back?',
    });
    const asAarav = (await h.get('/api/lost/items', AARAV)).body as LostItem[];
    expect(asAarav).toHaveLength(1);
    expect(asAarav[0]).toMatchObject({ isMine: false, author: { kind: 'anonymous' } });
    expect(JSON.stringify(asAarav)).not.toContain(KABIR);
  });

  it('shows the enrollment number when not anonymous; lost items never keep a check question', async () => {
    const item = await create(AARAV, { kind: 'lost', anonymous: false });
    expect(item.author).toEqual({ kind: 'enrollment', enrollment: AARAV });
    expect(item.checkQuestion).toBeUndefined();
  });

  it('staff and faculty always post anonymously', async () => {
    const staff = await h.staff();
    const item = await h.services.lostFound.create(staff, lostInput({ anonymous: false }) as never);
    expect(item.author).toEqual({ kind: 'anonymous' });
  });

  it('rejects invalid posts', async () => {
    expect((await h.post('/api/lost/items', KABIR, lostInput({ where: '  ' }))).status).toBe(400);
    expect((await h.post('/api/lost/items', KABIR, lostInput({ what: 'x'.repeat(81) }))).status).toBe(400);
    const future = new Date(h.clock.now().getTime() + 2 * HOUR).toISOString();
    expect((await h.post('/api/lost/items', KABIR, lostInput({ when: future }))).status).toBe(400);
  });

  it('stores the photo without its metadata, for the poster only', async () => {
    const item = await create(KABIR);
    expect((await putPhoto(item.id, AARAV, EXIF_JPEG)).status).toBe(403);
    expect((await putPhoto(item.id, KABIR, Buffer.from('not a jpeg'))).status).toBe(400);
    expect((await putPhoto(item.id, KABIR, Buffer.from('{}'), 'application/json')).status).toBe(400);
    expect((await putPhoto(item.id, KABIR, Buffer.alloc(LOST_PHOTO_MAX_BYTES + 1, 0xff))).status).toBe(413);
    expect((await putPhoto(item.id, KABIR, EXIF_JPEG)).status).toBe(204);

    const photo = await request(h.app).get(`/api/lost/items/${item.id}/photo`).set('X-Dev-User', AARAV).buffer(true);
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toBe('image/jpeg');
    const bytes = photo.body as Buffer;
    expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(bytes.toString('latin1')).not.toMatch(/Exif|GPS/);
    expect((await h.get(`/api/lost/items/${item.id}`, AARAV)).body.hasPhoto).toBe(true);
    expect((await request(h.app).get(`/api/lost/items/${item.id}/photo`)).status).toBe(401);
  });

  it('"This is mine" needs the check answer, which becomes the first DM message', async () => {
    const item = await create(KABIR);
    expect((await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, {})).status).toBe(400);
    expect((await h.post(`/api/lost/items/${item.id}/conversation`, KABIR, { answer: 'x' })).status).toBe(403);

    const open = await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'A blue whale' });
    expect(open.status).toBe(200);
    const cid = open.body.conversationId as string;
    // Asking again returns the same DM and doesn't repeat the answer.
    expect((await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'again' })).body.conversationId).toBe(cid);

    const asPoster = await h.get(`/api/messages/${cid}/messages`, KABIR);
    expect(asPoster.body).toEqual([expect.objectContaining({ text: 'Check answer: A blue whale', mine: false })]);
    expect((await h.get(`/api/lost/items/${item.id}`, AARAV)).body.conversationId).toBe(cid);
  });

  it('a lost item can be answered with no check question; the DM starts empty', async () => {
    const item = await create(KABIR, { kind: 'lost', checkQuestion: undefined });
    const { conversationId } = (await h.post(`/api/lost/items/${item.id}/conversation`, RIYA, {})).body;
    expect((await h.get(`/api/messages/${conversationId}/messages`, RIYA)).body).toEqual([]);
  });

  it('keeps an anonymous poster anonymous in the DM; the poster sees the first name only', async () => {
    const item = await create(KABIR);
    const { conversationId } = (await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'Whale' })).body;

    const asReplier = conversation.parse((await h.get(`/api/messages/${conversationId}`, AARAV)).body);
    expect(asReplier).toMatchObject({ role: 'replier', other: { name: 'Anonymous', anonymous: true }, canReply: true });
    expect(asReplier.subject).toEqual({ kind: 'lost', id: item.id, itemKind: 'found', what: 'Black earbuds case', hasPhoto: false, status: 'open' });
    const inbox = JSON.stringify((await h.get('/api/messages', AARAV)).body);
    expect(inbox).not.toMatch(/Kabir|E23BBAU0107/);

    const asPoster = conversation.parse((await h.get(`/api/messages/${conversationId}`, KABIR)).body);
    expect(asPoster).toMatchObject({ role: 'poster', other: { name: 'Aarav' } });
    expect(asPoster.other.enrollment).toBeUndefined();
  });

  it('shows a named poster with first name and enrollment number', async () => {
    const item = await create(KABIR, { anonymous: false });
    const { conversationId } = (await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'Whale' })).body;
    const asReplier = (await h.get(`/api/messages/${conversationId}`, AARAV)).body;
    expect(asReplier.other).toEqual({ name: 'Kabir', enrollment: KABIR });
  });

  it('the poster resolves it: shown 3 days, closed to new replies, existing DMs keep working', async () => {
    const item = await create(KABIR);
    const { conversationId } = (await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'Whale' })).body;
    expect((await h.post(`/api/lost/items/${item.id}/resolve`, AARAV)).status).toBe(403);
    const resolved = await h.post(`/api/lost/items/${item.id}/resolve`, KABIR);
    expect(resolved.body).toMatchObject({ status: 'resolved', resolvedAt: expect.any(String) });
    expect((await h.post(`/api/lost/items/${item.id}/resolve`, KABIR)).status).toBe(409);

    expect((await h.post(`/api/lost/items/${item.id}/conversation`, MEERA, { answer: 'Mine' })).status).toBe(409);
    expect((await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, {})).body.conversationId).toBe(conversationId);
    expect((await h.post(`/api/messages/${conversationId}/messages`, AARAV, { text: 'Thanks!' })).status).toBe(201);

    expect((await h.get('/api/lost/items', MEERA)).body).toHaveLength(1);
    h.clock.advance(RESOLVED_LOST_ITEM_VISIBLE_MS);
    expect((await h.get('/api/lost/items', MEERA)).body).toHaveLength(0);
    expect((await h.get(`/api/lost/items/${item.id}`, MEERA)).status).toBe(404);
    expect((await h.get(`/api/lost/items/${item.id}`, AARAV)).status).toBe(200); // has a DM about it
  });

  it('open items expire after 30 days', async () => {
    const item = await create(KABIR);
    h.clock.advance(LOST_ITEM_MAX_AGE_MS);
    expect((await h.get('/api/lost/items', AARAV)).body).toHaveLength(0);
    expect((await h.get(`/api/lost/items/${item.id}`, KABIR)).body.status).toBe('expired');
    expect((await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'x' })).status).toBe(409);
    expect((await h.post(`/api/lost/items/${item.id}/resolve`, KABIR)).status).toBe(409);
  });

  it('404s unknown items and needs sign-in', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await h.get(`/api/lost/items/${unknown}`, KABIR)).status).toBe(404);
    expect((await h.post(`/api/lost/items/${unknown}/conversation`, KABIR, {})).status).toBe(404);
    expect((await h.get('/api/lost/items')).status).toBe(401);
  });

  it('no response ever links an anonymous post to its poster', async () => {
    const item = await create(KABIR);
    await putPhoto(item.id, KABIR, EXIF_JPEG);
    const { conversationId } = (await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'Whale' })).body;
    await h.post(`/api/messages/${conversationId}/messages`, KABIR, { text: 'Yes, that is it. Come to the library.' });
    await h.get('/api/lost/items', AARAV);
    await h.get(`/api/lost/items/${item.id}`, AARAV);
    await h.get('/api/messages', AARAV);
    await h.get(`/api/messages/${conversationId}`, AARAV);
    await h.get(`/api/messages/${conversationId}/messages`, AARAV);
    await h.post(`/api/lost/items/${item.id}/resolve`, KABIR);
    await h.get(`/api/messages/${conversationId}`, AARAV);

    const all = h.bodies.join('\n');
    expect(all).not.toMatch(/Kabir|E23BBAU0107|bennett\.edu\.in/i);
    for (const id of [...h.accountIds, ...h.authorIds]) expect(all).not.toContain(id);
    expect(all).not.toMatch(/accountId|authorId|email/i);
  });
});
