import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../log';
import { AARAV, createHarness, KABIR, listingInput, matchInput, MEERA, rideInput, RIYA, type Harness } from '../testing/harness';
import { runChatCleanup } from './chatCleanup';

/** Chats erase themselves once their subject is over long enough (decision 45). */
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(() => h.close());

const cleanup = () => runChatCleanup({ ...h.services, log: createLogger('silent') }, h.clock.now());
const dmStatus = async (cid: string, as: string) => (await h.get(`/api/messages/${cid}`, as)).status;
const requestIdOf = async (cid: string, as: string) => (await h.get(`/api/messages/${cid}`, as)).body.subject.request.id as string;

describe('rides', () => {
  /** Kabir's ride leaving in 2 h; Riya asked (a DM), was accepted (group chat), and wrote in it. */
  async function ride() {
    const r = (await h.post('/api/rides', KABIR, rideInput(h, {}, 2))).body as { id: string };
    const cid = (await h.post(`/api/rides/${r.id}/requests`, RIYA)).body.conversationId as string;
    await h.post(`/api/rides/requests/${await requestIdOf(cid, KABIR)}/accept`, KABIR);
    await h.post(`/api/rides/${r.id}/chat/messages`, RIYA, { text: 'Gate 2?' });
    return { rideId: r.id, cid };
  }

  it('keeps everything until 24 h after departure, then erases the DMs, the group chat and their bell items; the ride stays', async () => {
    const { rideId, cid } = await ride();
    expect((await h.get('/api/notifications', KABIR)).body.length).toBeGreaterThan(0);

    h.clock.advance(2 * HOUR + DAY - HOUR); // 23 h after departure
    expect(await cleanup()).toEqual({ dms: 0, rideChats: 0, gameChats: 0 });
    expect(await dmStatus(cid, RIYA)).toBe(200);

    h.clock.advance(2 * HOUR); // 25 h after
    expect(await cleanup()).toEqual({ dms: 1, rideChats: 1, gameChats: 0 });
    expect(await dmStatus(cid, RIYA)).toBe(404);
    expect(await dmStatus(cid, KABIR)).toBe(404);
    expect(await h.services.rides.groupChatsDue(h.clock.now())).toEqual([]);
    expect(((await h.get('/api/notifications', KABIR)).body as Array<{ href: string }>).filter((n) => n.href.includes(cid) || n.href.includes(rideId))).toEqual([]);
    expect((await h.get(`/api/rides/${rideId}`, KABIR)).status).toBe(200);

    expect(await cleanup()).toEqual({ dms: 0, rideChats: 0, gameChats: 0 }); // nothing left: safe to run again
  });

  it('a ride cancelled early is erased 24 h after the cancel, not after its old departure time', async () => {
    const r = (await h.post('/api/rides', KABIR, rideInput(h, {}, 5 * 24))).body as { id: string };
    const cid = (await h.post(`/api/rides/${r.id}/requests`, RIYA)).body.conversationId as string;
    await h.post(`/api/rides/${r.id}/leave`, KABIR); // nobody accepted: cancelled
    h.clock.advance(DAY + HOUR);
    expect((await cleanup()).dms).toBe(1);
    expect(await dmStatus(cid, RIYA)).toBe(404);
  });
});

describe('games', () => {
  it('erases the game chats 24 h after the start', async () => {
    const m = (await h.post('/api/sports/matches', AARAV, matchInput(h, {}, 2))).body as { id: string };
    const cid = (await h.post(`/api/sports/matches/${m.id}/requests`, MEERA)).body.conversationId as string;
    await h.post(`/api/sports/requests/${await requestIdOf(cid, AARAV)}/accept`, AARAV);
    h.clock.advance(2 * HOUR + DAY + HOUR);
    expect(await cleanup()).toEqual({ dms: 1, rideChats: 0, gameChats: 1 });
    expect(await dmStatus(cid, MEERA)).toBe(404);
  });
});

describe('Buy & Sell and Lost & Found', () => {
  it('a sold listing’s chats go 3 days after the sale; an active listing’s never', async () => {
    const sold = (await h.post('/api/market/listings', AARAV, listingInput())).body as { id: string };
    const active = (await h.post('/api/market/listings', AARAV, listingInput({ title: 'Lamp' }))).body as { id: string };
    const soldDm = (await h.post(`/api/market/listings/${sold.id}/conversation`, KABIR)).body.conversationId as string;
    const activeDm = (await h.post(`/api/market/listings/${active.id}/conversation`, KABIR)).body.conversationId as string;
    await h.post(`/api/market/listings/${sold.id}/sold`, AARAV);
    h.clock.advance(3 * DAY - HOUR);
    expect((await cleanup()).dms).toBe(0);
    h.clock.advance(2 * HOUR);
    expect((await cleanup()).dms).toBe(1);
    expect(await dmStatus(soldDm, KABIR)).toBe(404);
    expect(await dmStatus(activeDm, KABIR)).toBe(200);
  });

  it('a resolved Lost & Found item’s chats go 3 days after it was resolved', async () => {
    const when = h.clock.now().toISOString();
    const item = (await h.post('/api/lost/items', RIYA, { kind: 'lost', what: 'Umbrella', where: 'Gym', when, anonymous: true })).body as { id: string };
    const cid = (await h.post(`/api/lost/items/${item.id}/conversation`, MEERA, {})).body.conversationId as string;
    await h.post(`/api/lost/items/${item.id}/resolve`, RIYA);
    h.clock.advance(3 * DAY + HOUR);
    expect((await cleanup()).dms).toBe(1);
    expect(await dmStatus(cid, MEERA)).toBe(404);
  });
});

describe('a failing step', () => {
  it('does not stop the other step, and the run still fails', async () => {
    const m = (await h.post('/api/sports/matches', AARAV, matchInput(h, {}, 2))).body as { id: string };
    const cid = (await h.post(`/api/sports/matches/${m.id}/requests`, MEERA)).body.conversationId as string;
    await h.post(`/api/sports/requests/${await requestIdOf(cid, AARAV)}/accept`, AARAV);
    h.clock.advance(2 * HOUR + DAY + HOUR);
    const broken = { ...h.services.chat, eraseConversations: () => Promise.reject(new Error('mid-erase write')) };
    await expect(runChatCleanup({ ...h.services, chat: broken, log: createLogger('silent') }, h.clock.now())).rejects.toThrow('mid-erase write');
    expect(await h.services.sports.groupChatsDue(h.clock.now())).toEqual([]); // the game chat still went
    expect(await cleanup()).toEqual({ dms: 1, rideChats: 0, gameChats: 0 }); // the next run finishes the DM
  });
});
