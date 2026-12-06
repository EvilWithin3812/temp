import { mediaReady, uploadTicket } from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEV_ACCOUNTS } from '../modules/accounts';
import { AARAV, createHarness, KABIR, listingInput, matchInput, MEERA, PUBLIC_ORIGIN, rideInput, RIYA, type Harness } from '../testing/harness';
import { gpsJpeg } from '../testing/jpeg';
import { LOGO_CARD_PATH, SHARE_CACHE_CONTROL } from './sharePage';

/** Shared rides, games, listings and Lost & Found (`/s/<kind>/<id>`, decision 43). */
const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const ENROLLMENT = /[A-Z]\d{2}[A-Z]{3,5}\d{4}/;

function meta(html: string, key: string): string | undefined {
  return new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`).exec(html)?.[1];
}

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  return () => h.close();
});

const page = (path: string) => request(h.app).get(path);
const decode = (s: string | undefined) => (s ?? '').replace(/&amp;/g, '&').replace(/&#39;/g, "'");

/** Nothing about any person: no name, enrollment number or id. */
function expectNoPeople(html: string) {
  expect(html).not.toMatch(ENROLLMENT);
  for (const id of [...h.authorIds, ...h.accountIds]) expect(html).not.toContain(id);
  for (const a of DEV_ACCOUNTS) for (const part of a.fullName.split(' ')) expect(html).not.toContain(part);
}

describe('shared ride', () => {
  it('shows destination, time and seats left, a drawn card, and opens the ride; never the host or the meeting point', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h, { note: 'Kabir here, split the fare', meetPoint: 'Hostel B gate' }))).body as { id: string };
    const res = await page(`/s/ride/${ride.id}`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe(SHARE_CACHE_CONTROL);
    expect(decode(meta(res.text, 'og:title'))).toBe('Cab to IGI Airport, T3 · Bennett Cirxle');
    expect(meta(res.text, 'og:description')).toMatch(/, \d{1,2}:\d{2} (am|pm) · 3 seats left$/);
    expect(meta(res.text, 'og:image')).toMatch(new RegExp(`^${PUBLIC_ORIGIN}/s/ride/${ride.id}/card\\.png\\?v=[0-9a-f]{12}$`));
    expect(meta(res.text, 'twitter:card')).toBe('summary_large_image');
    expect(res.text).toContain(`location.replace("/rides/${ride.id}")`);
    expect(res.text).not.toContain('Hostel B gate');
    expectNoPeople(res.text);
  });

  it('a full ride still previews, saying full', async () => {
    const full = (await h.post('/api/rides', KABIR, rideInput(h, { seatsTotal: 1 }))).body as { id: string };
    const res = await page(`/s/ride/${full.id}`);
    expect(decode(meta(res.text, 'og:title'))).toBe('Cab to IGI Airport, T3 · Bennett Cirxle');
    expect(meta(res.text, 'og:description')).toMatch(/, \d{1,2}:\d{2} (am|pm) · full$/);
  });

  it('a cancelled or departed ride is no longer available', async () => {
    const gone = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string };
    await h.post(`/api/rides/${gone.id}/leave`, KABIR); // nobody in it: cancelled
    const soon = (await h.post('/api/rides', KABIR, rideInput(h, {}, 1))).body as { id: string };
    h.clock.advance(2 * 60 * 60 * 1000);
    for (const id of [gone.id, soon.id]) {
      const res = await page(`/s/ride/${id}`);
      expect(meta(res.text, 'og:description')).toBe('This is no longer available.');
      expect(meta(res.text, 'og:image')).toBe(`${PUBLIC_ORIGIN}${LOGO_CARD_PATH}`);
    }
  });
});

describe('shared game', () => {
  it('shows sport, time and how many are needed; never the organizer or the venue', async () => {
    const m = (await h.post('/api/sports/matches', AARAV, matchInput(h, { venue: 'Indoor court 2' }))).body as { id: string };
    const res = await page(`/s/game/${m.id}`);
    expect(decode(meta(res.text, 'og:title'))).toBe('Badminton · Bennett Cirxle');
    expect(meta(res.text, 'og:description')).toMatch(/· need 2 players$/);
    expect(res.text).toContain(`location.replace("/games/${m.id}")`);
    expect(res.text).not.toContain('Indoor court 2');
    expectNoPeople(res.text);
  });

  it('a full game says full; a started one is no longer available', async () => {
    const full = (await h.post('/api/sports/matches', AARAV, matchInput(h, { playersTotal: 3, playersAlreadyIn: 2 }))).body as { id: string };
    const dm = (await h.post(`/api/sports/matches/${full.id}/requests`, RIYA)).body.conversationId as string;
    const requestId = (await h.get(`/api/messages/${dm}`, AARAV)).body.subject.request.id as string;
    expect((await h.post(`/api/sports/requests/${requestId}/accept`, AARAV)).status).toBe(204); // the last spot: full
    expect(meta((await page(`/s/game/${full.id}`)).text, 'og:description')).toMatch(/· full$/);
    const soon = (await h.post('/api/sports/matches', AARAV, matchInput(h, {}, 1))).body as { id: string };
    h.clock.advance(2 * 60 * 60 * 1000);
    expect(meta((await page(`/s/game/${soon.id}`)).text, 'og:description')).toBe('This is no longer available.');
  });
});

describe('shared listing', () => {
  const putFile = (ticket: { uploadUrl: string; headers: Record<string, string> }, body: Buffer) =>
    request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set('Content-Type', ticket.headers['Content-Type']!).send(body);

  it("shows title, price and the first photo, and opens Buy & Sell; never the seller's name or enrollment", async () => {
    const jpeg = gpsJpeg();
    const t = uploadTicket.parse((await h.post('/api/media/uploads', MEERA, { kind: 'photo', contentType: 'image/jpeg', bytes: jpeg.length, purpose: 'listing' })).body);
    expect((await putFile(t, jpeg)).status).toBe(200);
    const photo = mediaReady.parse((await h.post(`/api/media/${t.mediaId}/complete`, MEERA)).body);
    const l = (await h.post('/api/market/listings', MEERA, listingInput({ photoIds: [photo.mediaId] }))).body as { id: string };
    const res = await page(`/s/sell/${l.id}`);
    expect(decode(meta(res.text, 'og:title'))).toBe('Casio fx-991EX calculator · Bennett Cirxle');
    expect(meta(res.text, 'og:description')).toBe('₹900 · Buy & Sell'.replace('&', '&amp;'));
    expect(meta(res.text, 'og:image')).toBe(`${PUBLIC_ORIGIN}${photo.url}`);
    expect(res.text).toContain('location.replace("/explore/sell")');
    expectNoPeople(res.text);
  });

  it('a sold listing is no longer available', async () => {
    const l = (await h.post('/api/market/listings', MEERA, listingInput())).body as { id: string };
    await h.post(`/api/market/listings/${l.id}/sold`, MEERA);
    expect(meta((await page(`/s/sell/${l.id}`)).text, 'og:description')).toBe('This is no longer available.');
  });
});

describe('shared Lost & Found', () => {
  it('shows kind, what and where; never the poster, the photo or the check question', async () => {
    const when = h.clock.now().toISOString();
    const item = (
      await h.post('/api/lost/items', RIYA, { kind: 'found', what: 'Black water bottle', where: 'Library', when, checkQuestion: 'Colour of the lid?', anonymous: false })
    ).body as { id: string };
    const res = await page(`/s/lost/${item.id}`);
    expect(decode(meta(res.text, 'og:title'))).toBe('Found: Black water bottle · Bennett Cirxle');
    expect(meta(res.text, 'og:description')).toBe('Library');
    expect(meta(res.text, 'og:image')).toMatch(/\/s\/lost\/.+\/card\.png\?v=/);
    expect(res.text).not.toContain('Colour of the lid');
    expectNoPeople(res.text);
  });
});

describe('/s/ links in general', () => {
  it('an unknown id, a bad id or a bad kind all get the same plain page (200)', async () => {
    for (const path of [`/s/ride/${UNKNOWN}`, '/s/ride/not-a-uuid', `/s/post/${UNKNOWN}`]) {
      const res = await page(path);
      expect(res.status).toBe(200);
      expect(meta(res.text, 'og:description')).toBe('This is no longer available.');
      expect(meta(res.text, 'og:image')).toBe(`${PUBLIC_ORIGIN}${LOGO_CARD_PATH}`);
    }
  });

  it('draws the card as a 1200 × 630 PNG; anything gone goes to the logo card', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string };
    const png = await request(h.app).get(`/s/ride/${ride.id}/card.png`).buffer(true);
    expect(png.status).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect([(png.body as Buffer).readUInt32BE(16), (png.body as Buffer).readUInt32BE(20)]).toEqual([1200, 630]);
    const gone = await request(h.app).get(`/s/game/${UNKNOWN}/card.png`);
    expect(gone.status).toBe(302);
    expect(gone.headers.location).toBe(LOGO_CARD_PATH);
  }, 20_000);
});
