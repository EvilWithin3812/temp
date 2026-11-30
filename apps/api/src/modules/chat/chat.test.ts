import { conversation, dmMessage, type Conversation, type DmMessage } from '@circle/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, listingInput, MEERA, RIYA, type Harness } from '../../testing/harness';

describe('Buy & Sell DMs', () => {
  let h: Harness;
  let listingId: string;

  beforeEach(async () => {
    h = await createHarness();
    // Aarav sells; Kabir is the buyer in most tests.
    listingId = (await h.post('/api/market/listings', AARAV, listingInput())).body.id as string;
  });

  const open = (as: string, id = listingId) => h.post(`/api/market/listings/${id}/conversation`, as);
  const send = (as: string, id: string, text: unknown) => h.post(`/api/messages/${id}/messages`, as, { text });

  describe('get-or-create', () => {
    it('returns the same conversation id twice', async () => {
      const a = await open(KABIR);
      const b = await open(KABIR);
      expect(a.status).toBe(200);
      expect(a.body).toEqual({ conversationId: expect.any(String) });
      expect(b.body.conversationId).toBe(a.body.conversationId);
    });

    it('gives each buyer their own conversation', async () => {
      const kabir = await open(KABIR);
      const meera = await open(MEERA);
      expect(meera.body.conversationId).not.toBe(kabir.body.conversationId);
    });

    it("can't message your own listing (403)", async () => {
      const res = await open(AARAV);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('404 for an unknown listing', async () => {
      const res = await open(KABIR, '00000000-0000-4000-8000-000000000000');
      expect(res.status).toBe(404);
    });

    it("can't open a new DM on a sold listing (409), but an existing one still works", async () => {
      const existing = await open(KABIR);
      expect((await h.post(`/api/market/listings/${listingId}/sold`, AARAV)).status).toBe(200);

      const fresh = await open(MEERA);
      expect(fresh.status).toBe(409);
      expect(fresh.body.error.code).toBe('conflict');

      const again = await open(KABIR);
      expect(again.status).toBe(200);
      expect(again.body.conversationId).toBe(existing.body.conversationId);
      expect((await send(KABIR, existing.body.conversationId as string, 'Still there?')).status).toBe(201);
      const seen = await h.get(`/api/messages/${existing.body.conversationId}`, AARAV);
      expect(seen.body.subject).toMatchObject({ kind: 'listing', status: 'sold' });
    });
  });

  it('shows each side the other as first name + enrollment, with their role', async () => {
    const { conversationId } = (await open(KABIR)).body as { conversationId: string };
    const asBuyer = conversation.parse((await h.get(`/api/messages/${conversationId}`, KABIR)).body);
    expect(asBuyer).toMatchObject({
      id: conversationId,
      role: 'buyer',
      other: { name: 'Aarav', enrollment: AARAV },
      subject: { kind: 'listing', id: listingId, title: 'Casio fx-991EX calculator', pricePaise: 90000, status: 'active' },
      lastMessage: null,
      unread: 0,
    });
    const asSeller = conversation.parse((await h.get(`/api/messages/${conversationId}`, AARAV)).body);
    expect(asSeller).toMatchObject({ role: 'seller', other: { name: 'Kabir', enrollment: KABIR } });
  });

  it('hides conversations from non-participants (404)', async () => {
    const { conversationId } = (await open(KABIR)).body as { conversationId: string };
    await send(KABIR, conversationId, 'Hi');
    for (const path of [`/api/messages/${conversationId}`, `/api/messages/${conversationId}/messages`]) {
      const res = await h.get(path, RIYA);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
    expect((await send(RIYA, conversationId, 'sneaky')).status).toBe(404);
    expect((await h.get('/api/messages', RIYA)).body).toEqual([]);
    // Same answer as a conversation that doesn't exist at all.
    expect((await h.get('/api/messages/00000000-0000-4000-8000-000000000000', RIYA)).status).toBe(404);
  });

  it('returns messages oldest first, with mine per viewer', async () => {
    const { conversationId } = (await open(KABIR)).body as { conversationId: string };
    await send(KABIR, conversationId, 'Is it available?');
    await send(AARAV, conversationId, 'Yes');
    await send(KABIR, conversationId, 'Great');

    const res = await h.get(`/api/messages/${conversationId}/messages`, KABIR);
    expect(res.status).toBe(200);
    const msgs = (res.body as DmMessage[]).map((m) => dmMessage.parse(m));
    expect(msgs.map((m) => [m.text, m.mine])).toEqual([
      ['Is it available?', true],
      ['Yes', false],
      ['Great', true],
    ]);
    expect(msgs.every((m) => m.conversationId === conversationId)).toBe(true);
  });

  it('counts unread messages from the other side and clears them when read', async () => {
    const { conversationId } = (await open(KABIR)).body as { conversationId: string };
    await send(KABIR, conversationId, 'Hi');
    await send(KABIR, conversationId, 'Still selling?');

    const unreadFor = async (as: string) =>
      ((await h.get('/api/messages', as)).body as Conversation[]).find((c) => c.id === conversationId)?.unread;

    expect(await unreadFor(AARAV)).toBe(2);
    expect(await unreadFor(KABIR)).toBe(0); // my own messages are never unread

    await h.get(`/api/messages/${conversationId}/messages`, AARAV); // Aarav opens the chat
    expect(await unreadFor(AARAV)).toBe(0);

    await send(KABIR, conversationId, 'Hello?');
    expect(await unreadFor(AARAV)).toBe(1);
    await send(AARAV, conversationId, 'Yes, sorry');
    expect(await unreadFor(KABIR)).toBe(1);
    expect(await unreadFor(AARAV)).toBe(1); // replying doesn't mark Kabir's message read; opening does

    const single = await h.get(`/api/messages/${conversationId}`, KABIR);
    expect(single.body.unread).toBe(1);
    expect(single.body.lastMessage).toMatchObject({ text: 'Yes, sorry', mine: false });
  });

  it('lists my conversations by latest activity first', async () => {
    const other = (await h.post('/api/market/listings', MEERA, listingInput({ title: 'Mini fridge' }))).body.id as string;
    const first = (await open(KABIR)).body.conversationId as string;
    const second = (await open(KABIR, other)).body.conversationId as string;

    let list = (await h.get('/api/messages', KABIR)).body as Conversation[];
    expect(list.map((c) => c.id)).toEqual([second, first]);

    await send(KABIR, first, 'Bump');
    list = (await h.get('/api/messages', KABIR)).body as Conversation[];
    expect(list.map((c) => c.id)).toEqual([first, second]);
    expect(list[0]).toMatchObject({ lastMessage: { text: 'Bump', mine: true }, role: 'buyer' });
    expect(list[0]?.updatedAt).toBe(list[0]?.lastMessage?.sentAt);
    list.forEach((c) => conversation.parse(c));
  });

  it('stores author ids for buyer, seller, sender and read cursor, never account ids', async () => {
    const { conversationId } = (await open(KABIR)).body as { conversationId: string };
    await send(KABIR, conversationId, 'Hi');
    const [kabir, aarav] = [h.seeded[0]!, h.seeded[1]!];
    const c = await h.repos.chat.findById(conversationId);
    expect(c).toMatchObject({
      subject: { kind: 'listing', id: listingId },
      starterAuthorId: kabir.authorId,
      ownerAuthorId: aarav.authorId,
    });
    const [m] = await h.repos.chat.listMessages(conversationId);
    expect(m?.senderAuthorId).toBe(kabir.authorId);
    expect((await h.repos.chat.getOverview(conversationId, aarav.authorId))?.unread).toBe(1);
    expect(JSON.stringify([c, m])).not.toMatch(new RegExp(`${kabir.accountId}|${aarav.accountId}`));
  });

  it("staff can't open a Buy & Sell DM (403): both sides see each other's enrollment number", async () => {
    const staff = await h.staff();
    await expect(h.services.market.openConversation(staff, listingId)).rejects.toMatchObject({ code: 'forbidden' });
  });

  describe('send validation', () => {
    let conversationId: string;
    beforeEach(async () => {
      conversationId = (await open(KABIR)).body.conversationId as string;
    });

    it.each([
      ['empty', ''],
      ['whitespace only', '   '],
      ['too long', 'x'.repeat(1001)],
      ['not a string', 42],
    ])('rejects %s text with 400', async (_label, text) => {
      const res = await send(KABIR, conversationId, text);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid');
    });

    it('accepts 1000 characters and trims', async () => {
      const ok = await send(KABIR, conversationId, `  ${'y'.repeat(1000)}  `);
      expect(ok.status).toBe(201);
      expect(dmMessage.parse(ok.body)).toMatchObject({ text: 'y'.repeat(1000), mine: true, conversationId });
    });
  });
});
