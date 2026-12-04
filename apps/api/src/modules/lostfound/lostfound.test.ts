import {
  conversation,
  LOST_ITEM_MAX_AGE_MS,
  lostItem,
  mediaReady,
  RESOLVED_LOST_ITEM_VISIBLE_MS,
  uploadTicket,
  type LostItem,
  type MediaPurpose,
  type MediaReady,
} from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, MEERA, PUBLIC_ORIGIN, RIYA, type Harness } from '../../testing/harness';
import { gpsJpeg } from '../../testing/jpeg';
import { namedAs } from '../../testing/authors';

const HOUR = 60 * 60 * 1000;
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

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
  /** The phone flow through the media module: ticket → PUT → complete (a JPEG with GPS in it). */
  const uploadPhoto = async (as: string, purpose: MediaPurpose = 'lost'): Promise<MediaReady> => {
    const jpeg = gpsJpeg();
    const t = await h.post('/api/media/uploads', as, { kind: 'photo', contentType: 'image/jpeg', bytes: jpeg.length, purpose });
    expect(t.status).toBe(201);
    const ticket = uploadTicket.parse(t.body);
    const put = await request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set(ticket.headers).send(jpeg);
    expect(put.status).toBe(200);
    const done = await h.post(`/api/media/${ticket.mediaId}/complete`, as);
    expect(done.status).toBe(200);
    return mediaReady.parse(done.body);
  };

  it('posts an anonymous found item with free-text place and a check question', async () => {
    const item = await create(KABIR);
    expect(item).toMatchObject({
      kind: 'found',
      where: 'Library, 2nd floor stairs',
      author: { kind: 'anonymous' },
      status: 'open',
      photoUrls: [],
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
    expect(item.author).toEqual(namedAs(AARAV));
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

  it('posts with a ready lost photo: shown on the item, the list and the DM subject', async () => {
    const photo = await uploadPhoto(KABIR);
    const item = await create(KABIR, { photoIds: [photo.mediaId] });
    expect(item.photoUrls).toEqual([photo.url]);
    expect(photo.url).toBe(`/media/${photo.mediaId}.jpg`);
    expect(await h.repos.media.findById(photo.mediaId)).toMatchObject({ status: 'attached', purpose: 'lost' });
    // Stored clean: no EXIF, no GPS, no camera name.
    const stored = await h.objects.get(`media/${photo.mediaId}.jpg`);
    expect(stored?.toString('latin1')).not.toMatch(/Exif|Kabir/);

    expect((await h.get(`/api/lost/items/${item.id}`, AARAV)).body.photoUrls).toEqual([photo.url]);
    const list = (await h.get('/api/lost/items', AARAV)).body as LostItem[];
    expect(list.find((i) => i.id === item.id)?.photoUrls).toEqual([photo.url]);

    const { conversationId } = (await h.post(`/api/lost/items/${item.id}/conversation`, AARAV, { answer: 'Whale' })).body;
    const asReplier = conversation.parse((await h.get(`/api/messages/${conversationId}`, AARAV)).body);
    expect(asReplier.subject).toMatchObject({ kind: 'lost', photoUrl: photo.url });
  });

  // That no item is left behind is checked on Postgres (test/lostfound.pg.test.ts): memory has no rollback.
  it('refuses a photo that isn’t mine, ready, unused and uploaded for Lost & Found', async () => {
    const theirs = await uploadPhoto(AARAV);
    const forListing = await uploadPhoto(KABIR, 'listing');
    const used = await uploadPhoto(KABIR);
    await create(KABIR, { photoIds: [used.mediaId] });
    const pending = await h.post('/api/media/uploads', KABIR, { kind: 'photo', contentType: 'image/jpeg', bytes: 100, purpose: 'lost' });

    const cases: [string[], RegExp][] = [
      [[theirs.mediaId], /^photoIds: unknown photo$/],
      [[UNKNOWN], /^photoIds: unknown photo$/],
      [[forListing.mediaId], /^photoIds: this photo was uploaded for a listing$/],
      [[used.mediaId], /^photoIds: this photo is already used$/],
      [[pending.body.mediaId as string], /^photoIds: this photo has not finished uploading$/],
    ];
    for (const [photoIds, message] of cases) {
      h.clock.advance(HOUR); // in case posting is rate limited
      const res = await h.post('/api/lost/items', KABIR, lostInput({ photoIds }));
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(message);
    }
    // At most one photo per item (LOST_MAX_PHOTOS).
    expect((await h.post('/api/lost/items', KABIR, lostInput({ photoIds: [theirs.mediaId, forListing.mediaId] }))).status).toBe(400);
    expect(await h.repos.media.findById(theirs.mediaId)).toMatchObject({ status: 'ready' });
  });

  it('the old photo routes are gone', async () => {
    const item = await create(KABIR);
    const put = await request(h.app)
      .put(`/api/lost/items/${item.id}/photo`)
      .set('Origin', PUBLIC_ORIGIN)
      .set('X-Dev-User', KABIR)
      .set('Content-Type', 'image/jpeg')
      .send(gpsJpeg());
    expect(put.status).toBe(404);
    expect((await h.get(`/api/lost/items/${item.id}/photo`, AARAV)).status).toBe(404);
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
    expect(asReplier.subject).toEqual({ kind: 'lost', id: item.id, itemKind: 'found', what: 'Black earbuds case', photoUrl: null, status: 'open' });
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
    expect(asReplier.other).toEqual({ name: 'Kabir' });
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
    const photo = await uploadPhoto(KABIR);
    const item = await create(KABIR, { photoIds: [photo.mediaId] });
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
