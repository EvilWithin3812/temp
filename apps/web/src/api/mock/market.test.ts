import { describe, expect, it } from 'vitest';
import { SOLD_LISTING_VISIBLE_MS } from '@circle/shared';
import { createMockApi } from './index';

/** A clock the test moves forward. */
function clock() {
  let t = Date.now();
  return { now: () => new Date(t), advance: (ms: number) => { t += ms; } };
}

describe('mock Buy & Sell: listings', () => {
  it('lists active and recently sold listings only', async () => {
    const api = createMockApi({ signedIn: true });
    const ids = (await api.market.list()).map((l) => l.id);
    expect(ids).toContain('s6'); // sold 1 day ago → SOLD
    expect(ids).not.toContain('s7'); // sold 4 days ago → hidden
  });

  it('shows a sold listing as SOLD for 3 days, then hides it', async () => {
    const c = clock();
    const api = createMockApi({ signedIn: true, now: c.now });
    const sold = await api.market.markSold('s5');
    expect(sold.status).toBe('sold');
    expect(sold.soldAt).toBe(c.now().toISOString());
    c.advance(SOLD_LISTING_VISIBLE_MS - 60_000);
    expect((await api.market.list()).find((l) => l.id === 's5')?.status).toBe('sold');
    c.advance(60_000);
    expect((await api.market.list()).map((l) => l.id)).not.toContain('s5');
  });

  it("only the seller marks it sold, and only while it's active", async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.market.markSold('s1')).rejects.toMatchObject({ code: 'forbidden' });
    await api.market.markSold('s5');
    await expect(api.market.markSold('s5')).rejects.toMatchObject({ code: 'conflict' });
    await expect(api.market.markSold('nope')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('mock Buy & Sell: DMs', () => {
  it('gets or creates one conversation per (listing, buyer)', async () => {
    const api = createMockApi({ signedIn: true });
    const a = await api.market.messageSeller('s4');
    const b = await api.market.messageSeller('s4');
    expect(b.conversationId).toBe(a.conversationId);
    const convo = await api.messages.get(a.conversationId);
    expect(convo).toMatchObject({ role: 'buyer', other: { name: 'Ishaan', enrollment: 'E25CSEU0907' }, lastMessage: null, unread: 0 });
  });

  it("can't message yourself about your own listing", async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.market.messageSeller('s5')).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses a new DM on a sold listing', async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.market.messageSeller('s6')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('keeps an existing DM open after the listing sells', async () => {
    const api = createMockApi({ signedIn: true });
    await api.market.markSold('s5'); // seeded dm1 is about s5
    expect((await api.messages.messages('dm1')).length).toBe(2);
    expect((await api.messages.send('dm1', 'Sold, sorry!')).mine).toBe(true);
  });

  it('tracks unread with a read cursor, and sending moves it', async () => {
    const c = clock();
    const api = createMockApi({ signedIn: true, now: c.now });
    const seeded = (await api.messages.list()).find((x) => x.id === 'dm1');
    expect(seeded).toMatchObject({ id: 'dm1', role: 'seller', other: { name: 'Riya', enrollment: 'E24BBAU0332' }, unread: 1 });
    expect(seeded!.lastMessage).toMatchObject({ mine: false, text: 'Could I pick it up from B-block tonight?' });

    const msgs = await api.messages.messages('dm1');
    expect(msgs.map((m) => m.mine)).toEqual([false, false]);
    expect((await api.messages.get('dm1')).unread).toBe(0);

    c.advance(1000);
    const sent = await api.messages.send('dm1', '  Yes, after 8  ');
    expect(sent).toMatchObject({ mine: true, text: 'Yes, after 8', conversationId: 'dm1' });
    const after = (await api.messages.list()).find((x) => x.id === 'dm1');
    expect(after!.lastMessage).toMatchObject({ mine: true, text: 'Yes, after 8' });
    expect(after!.updatedAt).toBe(sent.sentAt);
  });

  it('shows the listing as SOLD inside the DM once the seller marks it sold', async () => {
    const api = createMockApi({ signedIn: true });
    await api.market.markSold('s5');
    expect((await api.messages.get('dm1')).subject).toMatchObject({ kind: 'listing', status: 'sold' });
  });

  it('lists the most recently active conversation first', async () => {
    const c = clock();
    const api = createMockApi({ signedIn: true, now: c.now });
    const { conversationId } = await api.market.messageSeller('s2');
    c.advance(1000);
    await api.messages.send(conversationId, 'Hi! Still have the books?');
    expect((await api.messages.list()).map((x) => x.id)).toEqual([conversationId, 'dm3', 'dm1', 'dm2', 'dm4']);
  });

  it('rejects empty and too-long messages, and unknown conversations', async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.messages.send('dm1', '   ')).rejects.toMatchObject({ code: 'invalid' });
    await expect(api.messages.send('dm1', 'x'.repeat(1001))).rejects.toMatchObject({ code: 'invalid' });
    await expect(api.messages.get('nope')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.messages.messages('nope')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('never returns an email in listings or DMs', async () => {
    const api = createMockApi({ signedIn: true });
    const payload = JSON.stringify([await api.market.list(), await api.messages.list(), await api.messages.messages('dm1')]);
    expect(payload).not.toMatch(/@/);
  });
});
