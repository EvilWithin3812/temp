import { describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, listingInput, MEERA } from './testing/harness';

/**
 * Privacy: account ids, author ids and emails never leave the server (docs/TECH.md → Buy & Sell API,
 * docs/PRODUCT.md → Privacy). Exercises every endpoint, success and error paths, and scans
 * every response body.
 */
describe('privacy', () => {
  it('no response contains an email, an account id or an author id', async () => {
    const h = await createHarness();

    await h.get('/api/health');
    await h.get('/api/dev/accounts');
    const created = await h.post('/api/market/listings', AARAV, listingInput({ details: 'Box included' }));
    const listingId = created.body.id as string;
    await h.post('/api/market/listings', KABIR, listingInput({ title: 'Lamp' }));
    await h.get('/api/market/listings', KABIR);
    await h.get('/api/market/listings', AARAV);

    const open = await h.post(`/api/market/listings/${listingId}/conversation`, KABIR);
    const cid = open.body.conversationId as string;
    await h.post(`/api/market/listings/${listingId}/conversation`, AARAV); // 403
    await h.post(`/api/messages/${cid}/messages`, KABIR, { text: 'Hi, is it available?' });
    await h.post(`/api/messages/${cid}/messages`, AARAV, { text: 'Yes!' });
    await h.post(`/api/messages/${cid}/messages`, AARAV, { text: '' }); // 400
    await h.get('/api/messages', KABIR);
    await h.get('/api/messages', AARAV);
    await h.get(`/api/messages/${cid}`, KABIR);
    await h.get(`/api/messages/${cid}`, AARAV);
    await h.get(`/api/messages/${cid}`, MEERA); // 404
    await h.get(`/api/messages/${cid}/messages`, KABIR);
    await h.get(`/api/messages/${cid}/messages`, AARAV);
    await h.post(`/api/market/listings/${listingId}/sold`, KABIR); // 403
    await h.post(`/api/market/listings/${listingId}/sold`, AARAV);
    await h.post(`/api/market/listings/${listingId}/sold`, AARAV); // 409
    await h.post(`/api/market/listings/${listingId}/conversation`, MEERA); // 409
    await h.get('/api/market/listings', 'E99XXXU9999'); // 401
    await h.get('/api/nope'); // 404

    expect(h.bodies.length).toBeGreaterThan(20);
    expect(h.accountIds).toHaveLength(6);
    expect(h.authorIds).toHaveLength(6);
    const all = h.bodies.join('\n');
    expect(all).toContain(AARAV); // sanity: enrollment numbers are shown (Buy & Sell is never anonymous)
    expect(all.toLowerCase()).not.toContain('@bennett.edu.in');
    // Author ids would let anyone link one person's content together (and across anonymous posts).
    for (const id of [...h.accountIds, ...h.authorIds]) expect(all).not.toContain(id);
    expect(all).not.toMatch(/accountId|account_id|authorId|author_id|email/i);
  });
});
