import { SOLD_LISTING_VISIBLE_MS, listing, type Listing } from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, listingInput, type Harness } from '../../testing/harness';

const HOUR = 60 * 60 * 1000;

describe('market API', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  it('creates a listing with me as the seller', async () => {
    const res = await h.post('/api/market/listings', KABIR, listingInput({ details: '  barely used  ' }));
    expect(res.status).toBe(201);
    const body = listing.parse(res.body);
    expect(body).toMatchObject({ seller: KABIR, isMine: true, status: 'active', details: 'barely used' });
    expect(body.soldAt).toBeUndefined();
  });

  it('rejects invalid listings with 400 invalid', async () => {
    const res = await h.post('/api/market/listings', KABIR, listingInput({ title: '   ' }));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'invalid', message: expect.any(String) } });
    const bad = await h.post('/api/market/listings', KABIR, listingInput({ category: 'Cars' }));
    expect(bad.status).toBe(400);
  });

  it('rejects malformed JSON with 400 invalid', async () => {
    const res = await request(h.app)
      .post('/api/market/listings')
      .set('X-Dev-User', KABIR)
      .set('Content-Type', 'application/json')
      .send('{"title":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid');
  });

  it('lists visible listings newest first, with isMine per viewer', async () => {
    await h.post('/api/market/listings', KABIR, listingInput({ title: 'First' }));
    h.clock.advance(HOUR);
    await h.post('/api/market/listings', AARAV, listingInput({ title: 'Second' }));

    const asAarav = await h.get('/api/market/listings', AARAV);
    expect(asAarav.status).toBe(200);
    const items = (asAarav.body as Listing[]).map((l) => listing.parse(l));
    expect(items.map((l) => [l.title, l.seller, l.isMine])).toEqual([
      ['Second', AARAV, true],
      ['First', KABIR, false],
    ]);
  });

  it('keeps a sold listing visible for 3 days after soldAt, then hides it', async () => {
    const created = await h.post('/api/market/listings', KABIR, listingInput());
    const sold = await h.post(`/api/market/listings/${created.body.id}/sold`, KABIR);
    expect(sold.status).toBe(200);
    expect(sold.body.status).toBe('sold');
    const soldAt = new Date(sold.body.soldAt as string).getTime();

    // Just before the window closes: still shown, as sold.
    h.clock.advance(soldAt + SOLD_LISTING_VISIBLE_MS - 5000 - h.clock.now().getTime());
    const before = await h.get('/api/market/listings', AARAV);
    expect(before.body).toHaveLength(1);
    expect(before.body[0]).toMatchObject({ id: created.body.id, status: 'sold', soldAt: sold.body.soldAt });

    // After 3 days: hidden for everyone, the seller included.
    h.clock.advance(10_000);
    expect((await h.get('/api/market/listings', AARAV)).body).toEqual([]);
    expect((await h.get('/api/market/listings', KABIR)).body).toEqual([]);
  });

  describe('mark sold', () => {
    it('404 for an unknown listing', async () => {
      const res = await h.post('/api/market/listings/00000000-0000-4000-8000-000000000000/sold', KABIR);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    });

    it('400 for a malformed id', async () => {
      const res = await h.post('/api/market/listings/not-an-id/sold', KABIR);
      expect(res.status).toBe(400);
    });

    it('403 when not the seller', async () => {
      const created = await h.post('/api/market/listings', KABIR, listingInput());
      const res = await h.post(`/api/market/listings/${created.body.id}/sold`, AARAV);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('409 when the listing is no longer active', async () => {
      const created = await h.post('/api/market/listings', KABIR, listingInput());
      expect((await h.post(`/api/market/listings/${created.body.id}/sold`, KABIR)).status).toBe(200);
      const again = await h.post(`/api/market/listings/${created.body.id}/sold`, KABIR);
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('conflict');
    });

    it('200 with soldAt set for the seller', async () => {
      const created = await h.post('/api/market/listings', KABIR, listingInput());
      const res = await h.post(`/api/market/listings/${created.body.id}/sold`, KABIR);
      expect(res.status).toBe(200);
      const body = listing.parse(res.body);
      expect(body.status).toBe('sold');
      expect(body.soldAt).toBe(new Date(body.soldAt as string).toISOString());
    });
  });

  it('getSummary exposes only what chat needs', async () => {
    const created = await h.post('/api/market/listings', KABIR, listingInput());
    const summary = await h.services.market.getSummary(created.body.id as string);
    expect(summary).toEqual({
      id: created.body.id,
      title: 'Casio fx-991EX calculator',
      pricePaise: 90000,
      status: 'active',
      sellerAuthorId: h.authorIds[0],
    });
    expect(await h.services.market.getSummary('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it("stores the seller's author id, never the account id", async () => {
    const created = await h.post('/api/market/listings', KABIR, listingInput());
    const stored = await h.repos.market.findById(created.body.id as string);
    expect(stored?.sellerAuthorId).toBe(h.authorIds[0]);
    expect(JSON.stringify(stored)).not.toContain(h.accountIds[0]);
  });

  it("staff can't list: 403, because every listing shows an enrollment number", async () => {
    const staff = await h.staff();
    await expect(h.services.market.create(staff, listingInput() as never)).rejects.toMatchObject({
      code: 'forbidden',
      message: expect.stringMatching(/enrollment number/),
    });
    expect(await h.repos.market.listBySeller(staff.authorId)).toEqual([]);
  });
});
