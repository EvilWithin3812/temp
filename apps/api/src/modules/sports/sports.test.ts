import { conversation, createMatchInput, match, MATCH_LIST_GRACE_MS, playersNeeded, type Match } from '@circle/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, DEV, ISHAAN, KABIR, listingInput, matchInput, MEERA, RIYA, type Harness } from '../../testing/harness';

const HOUR = 60 * 60 * 1000;
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

describe('sports API', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  const create = async (as: string, overrides: Record<string, unknown> = {}, inHours = 24) => {
    const res = await h.post('/api/sports/matches', as, matchInput(h, overrides, inHours));
    expect(res.status).toBe(201);
    return match.parse(res.body);
  };
  const join = (as: string, id: string) => h.post(`/api/sports/matches/${id}/requests`, as);
  const messageOrganizer = (as: string, id: string) => h.post(`/api/sports/matches/${id}/conversation`, as);
  const list = async (as: string) => ((await h.get('/api/sports/matches', as)).body as Match[]).map((m) => match.parse(m));
  const find = async (as: string, id: string) => (await list(as)).find((m) => m.id === id);
  /** The request id, as the organizer sees it in the DM. */
  const requestIdIn = async (organizer: string, conversationId: string) => {
    const c = conversation.parse((await h.get(`/api/messages/${conversationId}`, organizer)).body);
    if (c.subject.kind !== 'match' || !c.subject.request) throw new Error('no request in conversation');
    return c.subject.request.id;
  };
  const joinAndGetRequest = async (player: string, organizer: string, matchId: string) => {
    const res = await join(player, matchId);
    expect(res.status).toBe(200);
    const conversationId = res.body.conversationId as string;
    return { conversationId, requestId: await requestIdIn(organizer, conversationId) };
  };
  const decide = (as: string, requestId: string, action: 'accept' | 'decline' | 'withdraw') =>
    h.post(`/api/sports/requests/${requestId}/${action}`, as);
  const cancel = (matchId: string) =>
    h.repos.sports.withLockedMatch(matchId, (m, tx) => tx.updateMatchStatus(m.status, 'cancelled'));

  describe('create', () => {
    it('creates a recruiting match with me as the organizer (display name only)', async () => {
      const m = await create(KABIR, { sport: 'Cricket', playersTotal: 8, playersAlreadyIn: 5 });
      expect(m).toMatchObject({
        sport: 'Cricket',
        playersTotal: 8,
        playersIn: 5,
        status: 'recruiting',
        organizer: { name: 'Kabir' },
        isMine: true,
        myRequest: 'none',
        conversationId: null,
      });
      expect(m.venue).toBeUndefined();
      expect(Object.keys(m.organizer)).toEqual(['name']);
    });

    it.each([
      ['a past start', { startsAt: new Date('2020-01-01T00:00:00Z').toISOString() }],
      ['an unparseable start', { startsAt: 'tomorrow-ish' }],
      ['an unknown sport', { sport: 'Quidditch' }],
      ['no open spot', { playersTotal: 4, playersAlreadyIn: 4 }],
      ['too many players', { playersTotal: 31 }],
    ])('rejects %s with 400', async (_label, overrides) => {
      const res = await h.post('/api/sports/matches', KABIR, matchInput(h, overrides));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid');
    });
  });

  describe('list', () => {
    it('shows recruiting matches soonest first, then full ones last', async () => {
      const late = await create(KABIR, {}, 48);
      const fullSoon = await create(AARAV, { playersTotal: 2, playersAlreadyIn: 1 }, 2);
      const early = await create(MEERA, {}, 5);
      const { requestId } = await joinAndGetRequest(RIYA, AARAV, fullSoon.id);
      expect((await decide(AARAV, requestId, 'accept')).status).toBe(204);

      const ids = (await list(DEV)).map((m) => [m.id, m.status]);
      expect(ids).toEqual([
        [early.id, 'recruiting'],
        [late.id, 'recruiting'],
        [fullSoon.id, 'full'],
      ]);
    });

    it('keeps a match for 2 h after its start, then drops it', async () => {
      const m = await create(KABIR, {}, 1);
      h.clock.advance(HOUR + MATCH_LIST_GRACE_MS - 10_000);
      expect(await find(AARAV, m.id)).toBeDefined();
      h.clock.advance(20_000);
      expect(await find(AARAV, m.id)).toBeUndefined();
      expect((await h.get('/api/sports/mine', KABIR)).body).toEqual([]);
    });

    it('drops cancelled matches', async () => {
      const m = await create(KABIR);
      await cancel(m.id);
      expect(await list(AARAV)).toEqual([]);
    });

    it('shows my request and my DM per viewer', async () => {
      const m = await create(KABIR);
      const { conversationId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      expect(await find(RIYA, m.id)).toMatchObject({ isMine: false, myRequest: 'requested', conversationId });
      expect(await find(AARAV, m.id)).toMatchObject({ myRequest: 'none', conversationId: null });
      expect(await find(KABIR, m.id)).toMatchObject({ isMine: true, myRequest: 'none', conversationId: null });
    });
  });

  describe("request to join (I'm in)", () => {
    let m: Match;
    beforeEach(async () => {
      m = await create(KABIR, { playersTotal: 3, playersAlreadyIn: 1 });
    });

    it('creates a DM and a requested join request; idempotent', async () => {
      const first = await join(RIYA, m.id);
      expect(first.status).toBe(200);
      expect(first.body).toEqual({ conversationId: expect.any(String) });
      const again = await join(RIYA, m.id);
      expect(again.body.conversationId).toBe(first.body.conversationId);

      const asPlayer = conversation.parse((await h.get(`/api/messages/${first.body.conversationId}`, RIYA)).body);
      expect(asPlayer).toMatchObject({
        role: 'player',
        other: { name: 'Kabir' },
        subject: { kind: 'match', id: m.id, sport: 'Badminton', playersTotal: 3, playersIn: 1, status: 'recruiting', request: { status: 'requested' } },
      });
      expect(asPlayer.other).not.toHaveProperty('enrollment');
      const asOrganizer = conversation.parse((await h.get(`/api/messages/${first.body.conversationId}`, KABIR)).body);
      expect(asOrganizer).toMatchObject({ role: 'organizer', other: { name: 'Riya' } });
      expect(asOrganizer.other).not.toHaveProperty('enrollment');
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'requested' });
    });

    it('is idempotent once accepted too', async () => {
      const { conversationId, requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      await decide(KABIR, requestId, 'accept');
      const again = await join(RIYA, m.id);
      expect(again.status).toBe(200);
      expect(again.body.conversationId).toBe(conversationId);
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'accepted', playersIn: 2 });
    });

    it('can ask again after a decline or a withdraw', async () => {
      const { conversationId, requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      expect((await decide(KABIR, requestId, 'decline')).status).toBe(204);
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'declined' });

      const again = await join(RIYA, m.id);
      expect(again.body.conversationId).toBe(conversationId);
      expect(await requestIdIn(KABIR, conversationId)).toBe(requestId); // same row, back to requested
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'requested' });

      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(204);
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'none' }); // withdrawn reads as none
      expect((await join(RIYA, m.id)).status).toBe(200);
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'requested' });
    });

    it("can't join your own match (403)", async () => {
      const res = await join(KABIR, m.id);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('404 for an unknown match, 400 for a malformed id', async () => {
      expect((await join(RIYA, UNKNOWN)).status).toBe(404);
      expect((await join(RIYA, 'nope')).status).toBe(400);
    });

    it('409 when the match is full, cancelled or past', async () => {
      const small = await create(AARAV, { playersTotal: 2, playersAlreadyIn: 1 });
      const { requestId } = await joinAndGetRequest(RIYA, AARAV, small.id);
      await decide(AARAV, requestId, 'accept');
      const full = await join(MEERA, small.id);
      expect(full.status).toBe(409);
      expect(full.body.error).toEqual({ code: 'conflict', message: 'This game is full' });

      await cancel(m.id);
      expect((await join(RIYA, m.id)).status).toBe(409);

      const soon = await create(MEERA, {}, 1);
      h.clock.advance(HOUR + MATCH_LIST_GRACE_MS);
      expect((await join(RIYA, soon.id)).status).toBe(409);
    });
  });

  describe('message organizer', () => {
    it('opens a DM without a request, also when the match is full', async () => {
      const m = await create(KABIR, { playersTotal: 2, playersAlreadyIn: 1 });
      const { requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      await decide(KABIR, requestId, 'accept');

      const res = await messageOrganizer(AARAV, m.id);
      expect(res.status).toBe(200);
      const again = await messageOrganizer(AARAV, m.id);
      expect(again.body.conversationId).toBe(res.body.conversationId);
      const c = conversation.parse((await h.get(`/api/messages/${res.body.conversationId}`, AARAV)).body);
      expect(c).toMatchObject({ role: 'player', subject: { kind: 'match', status: 'full', playersIn: 2, request: null } });
      expect(await find(AARAV, m.id)).toMatchObject({ myRequest: 'none', conversationId: res.body.conversationId });
    });

    it('a later "I\'m in" reuses the same DM', async () => {
      const m = await create(KABIR);
      const dm = await messageOrganizer(RIYA, m.id);
      expect((await join(RIYA, m.id)).body.conversationId).toBe(dm.body.conversationId);
    });

    it('403 own, 404 unknown', async () => {
      const m = await create(KABIR);
      expect((await messageOrganizer(KABIR, m.id)).status).toBe(403);
      expect((await messageOrganizer(KABIR, UNKNOWN)).status).toBe(404);
    });

    it('409 when cancelled or past, unless the DM already exists', async () => {
      const cancelled = await create(KABIR);
      const existing = await messageOrganizer(RIYA, cancelled.id);
      await cancel(cancelled.id);
      expect((await messageOrganizer(AARAV, cancelled.id)).status).toBe(409);
      expect((await messageOrganizer(RIYA, cancelled.id)).body.conversationId).toBe(existing.body.conversationId);

      const past = await create(MEERA, {}, 1);
      h.clock.advance(HOUR + MATCH_LIST_GRACE_MS);
      const res = await messageOrganizer(AARAV, past.id);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('conflict');
    });
  });

  describe('decide', () => {
    it('accept fills a spot: playersIn +1, need −1', async () => {
      const m = await create(KABIR, { playersTotal: 4, playersAlreadyIn: 2 });
      const { requestId, conversationId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(204);
      const after = await find(AARAV, m.id);
      expect(after).toMatchObject({ playersIn: 3, status: 'recruiting' });
      expect(playersNeeded(after as Match)).toBe(1);
      const c = conversation.parse((await h.get(`/api/messages/${conversationId}`, RIYA)).body);
      expect(c.subject).toMatchObject({ playersIn: 3, request: { id: requestId, status: 'accepted' } });
    });

    it('accepting the last spot makes it full and moves it to the bottom', async () => {
      const m = await create(KABIR, { playersTotal: 3, playersAlreadyIn: 2 }, 2);
      const other = await create(AARAV, {}, 30);
      expect((await list(DEV)).map((x) => x.id)).toEqual([m.id, other.id]);
      const { requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      await decide(KABIR, requestId, 'accept');
      const after = await list(DEV);
      expect(after.map((x) => x.id)).toEqual([other.id, m.id]);
      expect(after[1]).toMatchObject({ status: 'full', playersIn: 3 });
    });

    it('accept when full → 409 "This game is full"', async () => {
      const m = await create(KABIR, { playersTotal: 2, playersAlreadyIn: 1 });
      const a = await joinAndGetRequest(RIYA, KABIR, m.id);
      const b = await joinAndGetRequest(MEERA, KABIR, m.id);
      expect((await decide(KABIR, a.requestId, 'accept')).status).toBe(204);
      const res = await decide(KABIR, b.requestId, 'accept');
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'conflict', message: 'This game is full' });
      expect(await find(MEERA, m.id)).toMatchObject({ myRequest: 'requested', playersIn: 2 });
    });

    it('two concurrent accepts for the last spot fill it once', async () => {
      const m = await create(KABIR, { playersTotal: 2, playersAlreadyIn: 1 });
      const a = await joinAndGetRequest(RIYA, KABIR, m.id);
      const b = await joinAndGetRequest(MEERA, KABIR, m.id);
      const results = await Promise.all([decide(KABIR, a.requestId, 'accept'), decide(KABIR, b.requestId, 'accept')]);
      expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
      expect(await find(DEV, m.id)).toMatchObject({ playersIn: 2, status: 'full' });
    });

    it('decline leaves the spots alone', async () => {
      const m = await create(KABIR);
      const { requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      expect((await decide(KABIR, requestId, 'decline')).status).toBe(204);
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'declined', playersIn: 2 });
    });

    it('409 unless the request is requested', async () => {
      const m = await create(KABIR);
      const { requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      await decide(KABIR, requestId, 'decline');
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(409);
      expect((await decide(KABIR, requestId, 'decline')).status).toBe(409);
    });

    it('404 for anyone but the organizer (the player included), and for unknown ids', async () => {
      const m = await create(KABIR);
      const { requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      for (const as of [RIYA, AARAV]) {
        for (const action of ['accept', 'decline'] as const) {
          const res = await decide(as, requestId, action);
          expect(res.status).toBe(404);
          expect(res.body.error.code).toBe('not_found');
        }
      }
      expect((await decide(KABIR, UNKNOWN, 'accept')).status).toBe(404);
      expect(await find(RIYA, m.id)).toMatchObject({ myRequest: 'requested' });
    });
  });

  describe('withdraw', () => {
    it('only the player, only while requested', async () => {
      const m = await create(KABIR);
      const { requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      expect((await decide(KABIR, requestId, 'withdraw')).status).toBe(404); // organizer can't
      expect((await decide(AARAV, requestId, 'withdraw')).status).toBe(404);
      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(204);
      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(409);
      expect((await decide(KABIR, requestId, 'accept')).status).toBe(409);
    });

    it("can't withdraw once accepted (409)", async () => {
      const m = await create(KABIR);
      const { requestId } = await joinAndGetRequest(RIYA, KABIR, m.id);
      await decide(KABIR, requestId, 'accept');
      expect((await decide(RIYA, requestId, 'withdraw')).status).toBe(409);
    });
  });

  it('mine: upcoming matches I organize or was accepted into, soonest first', async () => {
    const own = await create(RIYA, {}, 30);
    const accepted = await create(KABIR, {}, 5);
    const requestedOnly = await create(AARAV, {}, 3);
    const declined = await create(MEERA, {}, 4);
    await create(ISHAAN, {}, 6); // not involved
    const cancelledOwn = await create(RIYA, {}, 7);
    await cancel(cancelledOwn.id);

    await decide(KABIR, (await joinAndGetRequest(RIYA, KABIR, accepted.id)).requestId, 'accept');
    await joinAndGetRequest(RIYA, AARAV, requestedOnly.id);
    await decide(MEERA, (await joinAndGetRequest(RIYA, MEERA, declined.id)).requestId, 'decline');

    const res = await h.get('/api/sports/mine', RIYA);
    expect(res.status).toBe(200);
    const mine = (res.body as Match[]).map((m) => match.parse(m));
    expect(mine.map((m) => [m.id, m.isMine, m.myRequest])).toEqual([
      [accepted.id, false, 'accepted'],
      [own.id, true, 'none'],
    ]);
  });

  it('lists match and listing DMs together, with enrollment only on the listing one', async () => {
    const listingId = (await h.post('/api/market/listings', AARAV, listingInput())).body.id as string;
    await h.post(`/api/market/listings/${listingId}/conversation`, RIYA);
    const m = await create(KABIR);
    await join(RIYA, m.id);

    const inbox = (await h.get('/api/messages', RIYA)).body as unknown[];
    const parsed = inbox.map((c) => conversation.parse(c));
    expect(parsed.map((c) => [c.subject.kind, c.role])).toEqual([
      ['match', 'player'],
      ['listing', 'buyer'],
    ]);
    expect(parsed[0]?.other).toEqual({ name: 'Kabir' });
    expect(parsed[1]?.other).toEqual({ name: 'Aarav', enrollment: AARAV });
  });

  it('staff (no enrollment number) can organize and join: Sports shows first names only', async () => {
    const staff = await h.staff();
    const own = await h.services.sports.create(staff, createMatchInput.parse(matchInput(h)));
    expect(own).toMatchObject({ isMine: true, organizer: { name: 'Rahul' } });
    const { conversationId } = await h.services.sports.requestToJoin(staff, (await create(KABIR)).id);
    const asOrganizer = conversation.parse((await h.get(`/api/messages/${conversationId}`, KABIR)).body);
    expect(asOrganizer).toMatchObject({ role: 'organizer', other: { name: 'Rahul' } });
    expect(asOrganizer.other).not.toHaveProperty('enrollment');
    const { conversationId: riyaDm } = (await join(RIYA, own.id)).body as { conversationId: string };
    const asStaff = conversation.parse(await h.services.chat.get(staff, riyaDm));
    expect(asStaff).toMatchObject({ role: 'organizer', other: { name: 'Riya' } });
    expect(asStaff.other).not.toHaveProperty('enrollment');
  });

  it('getSummary and getRequestOf expose only what chat needs', async () => {
    const m = await create(KABIR, { playersTotal: 4, playersAlreadyIn: 2 });
    const summary = await h.services.sports.getSummary(m.id);
    expect(summary).toEqual({
      id: m.id,
      sport: 'Badminton',
      startsAt: new Date(m.startsAt),
      playersTotal: 4,
      playersIn: 2,
      status: 'recruiting',
      organizerAuthorId: h.authorIds[0],
    });
    expect(await h.services.sports.getSummary(UNKNOWN)).toBeNull();
    expect(await h.services.sports.getRequestOf(m.id, h.authorIds[3] as string)).toBeNull();
  });
});
