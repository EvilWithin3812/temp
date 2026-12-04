import { describe, expect, it } from 'vitest';
import { createMockApi } from './index';
import type { ConversationRow, RideChatRow, RideRow, SeatRequestRow } from './seed';

/**
 * Ride group chats and the rides rules around them (docs/TECH.md → State machines → Ride group
 * chat, Seat request): members = host + accepted riders; joined / left / removed / host events;
 * host transfer to the rider accepted first; removed is final.
 */

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;
const HOUR = 3_600_000;

const withRide = (rideId: string, patch: Partial<RideRow>) => (rows: RideRow[]) =>
  rows.map((r) => (r.id === rideId ? { ...r, ...patch } : r));
const plusRequests = (...extra: SeatRequestRow[]) => (rows: SeatRequestRow[]) => [...rows, ...extra];
const rideConversation = (id: string, rideId: string, starterId: string, ownerId: string): ConversationRow =>
  ({ id, subject: { kind: 'ride', rideId }, starterId, ownerId, createdAt: new Date().toISOString(), readCount: {} });
/** A clock the test moves forward (so sent times and read cursors differ). */
function clock(start = Date.now()) {
  let t = start;
  return { now: () => new Date(t), advance: (ms: number) => void (t += ms) };
}

describe('mock ride group chats: reading', () => {
  it('lists the chats I am in, latest activity first, with unread counts and first names only', async () => {
    const api = createMockApi({ signedIn: true });
    const chats = await api.rides.chats();
    // ride6 (Meera's, her message 50 min ago, unread), ride5 (mine, read), ride3 (mine, nobody in it yet).
    expect(chats.map((c) => [c.rideId, c.unread, c.amHost])).toEqual([['ride6', 1, false], ['ride5', 0, true], ['ride3', 0, true]]);
    expect(chats[0]).toMatchObject({
      ride: { destination: 'Cyber Hub, Gurugram', status: 'open', seatsTotal: 3, seatsTaken: 2 },
      members: [{ name: 'Meera', isOrganizer: true, isMe: false }, { name: 'Kabir', isOrganizer: false, isMe: true }],
      lastMessage: { kind: 'text', from: 'Meera', mine: false, text: 'Cab is booked, about 300 each.' },
      canSend: true,
    });
    // requestId only reaches the host, and only on riders.
    expect(chats[0]!.members.some((m) => m.requestId)).toBe(false);
    expect(chats[1]!.members.map((m) => m.requestId)).toEqual([undefined, 'sr4', 'sr5']);
    expect(chats[2]).toMatchObject({ members: [{ name: 'Kabir' }], lastMessage: null });
    const json = JSON.stringify(chats);
    expect(json).not.toMatch(ENROLLMENT);
    expect(json).not.toMatch(/@|a_\d|a_me|"course"|"year"/);
  });

  it('reads messages and events oldest first and marks the chat read', async () => {
    const api = createMockApi({ signedIn: true });
    const lines = await api.rides.chatMessages('ride6');
    expect(lines.map((m) => [m.kind, m.from, m.mine])).toEqual([['joined', 'Kabir', true], ['text', 'Meera', false], ['text', 'Meera', false]]);
    expect(lines[0]!.text).toBeNull();
    expect((await api.rides.chat('ride6')).unread).toBe(0);
  });

  it('is not found for anyone outside it, a cancelled ride or an unknown one', async () => {
    const api = createMockApi({ signedIn: true, rides: withRide('ride5', { status: 'cancelled' }) });
    await expect(api.rides.chat('ride1')).rejects.toMatchObject({ code: 'not_found' }); // not in it
    await expect(api.rides.chatMessages('ride1')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.rides.sendChat('ride1', 'hi')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.rides.chat('ride5')).rejects.toMatchObject({ code: 'not_found' }); // cancelled
    await expect(api.rides.chat('nope')).rejects.toMatchObject({ code: 'not_found' });
    expect((await api.rides.chats()).map((c) => c.rideId)).not.toContain('ride5');
  });

  it('marks who is in the group chat on each ride', async () => {
    const api = createMockApi({ signedIn: true });
    expect((await api.rides.get('ride5')).inGroupChat).toBe(true); // host
    expect((await api.rides.get('ride6')).inGroupChat).toBe(true); // accepted rider
    expect((await api.rides.get('ride1')).inGroupChat).toBe(false);
  });

  it('keeps a chat listed for 7 days after departure, read-only once 2 h past', async () => {
    const c = clock();
    const api = createMockApi({ signedIn: true, now: c.now });
    c.advance(6 * 24 * HOUR); // ride6 (day 5, 17:30) left more than 2 h ago, whatever the time now
    const late = await api.rides.chat('ride6');
    expect(late.canSend).toBe(false);
    await expect(api.rides.sendChat('ride6', 'Anyone?')).rejects.toMatchObject({ code: 'conflict' });
    c.advance(9 * 24 * HOUR);
    expect((await api.rides.chats()).map((x) => x.rideId)).not.toContain('ride6');
  });
});

describe('mock ride group chats: writing', () => {
  it('sends as me, first name only, and counts others\' lines as unread until I read', async () => {
    const c = clock();
    const api = createMockApi({ signedIn: true, now: c.now });
    await api.rides.chatMessages('ride5');
    c.advance(1000);
    const sent = await api.rides.sendChat('ride5', '  See you at 9:50  ');
    expect(sent).toMatchObject({ rideId: 'ride5', kind: 'text', from: 'Kabir', mine: true, text: 'See you at 9:50' });
    const chat = await api.rides.chat('ride5');
    expect(chat).toMatchObject({ unread: 0, lastMessage: { id: sent.id }, updatedAt: sent.sentAt });
    await expect(api.rides.sendChat('ride5', '   ')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('the host alone has an empty chat dated by the ride', async () => {
    const api = createMockApi({ signedIn: true });
    const chat = await api.rides.chat('ride3');
    expect(chat).toMatchObject({ amHost: true, members: [{ name: 'Kabir', isOrganizer: true, isMe: true }], lastMessage: null, unread: 0, canSend: true });
    expect(await api.rides.chatMessages('ride3')).toEqual([]);
  });
});

describe('mock ride group chats: joining and leaving', () => {
  it('accepting a rider adds them, with a joined event', async () => {
    const api = createMockApi({ signedIn: true });
    await api.rides.decideRequest('sr2', 'accept');
    const chat = await api.rides.chat('ride3');
    expect(chat.members.map((m) => m.name)).toEqual(['Kabir', 'Riya']);
    expect(await api.rides.chatMessages('ride3')).toEqual([expect.objectContaining({ kind: 'joined', from: 'Riya', mine: false, text: null })]);
  });

  it('a rider who leaves gets a left event and loses the chat', async () => {
    let lines: RideChatRow[] = [];
    const api = createMockApi({ signedIn: true, rideChat: (seeded) => (lines = seeded) });
    await api.rides.leave('ride6');
    expect(lines.at(-1)).toMatchObject({ rideId: 'ride6', authorId: 'a_me', kind: 'left' });
    await expect(api.rides.chat('ride6')).rejects.toMatchObject({ code: 'not_found' });
    expect((await api.rides.get('ride6')).inGroupChat).toBe(false);
  });
});

describe('mock Rides: removing a rider (host)', () => {
  it('accepted → removed: frees the seat (full → open), adds a removed event and tells the rider', async () => {
    let lines: RideChatRow[] = [];
    const api = createMockApi({ signedIn: true, rides: withRide('ride5', { seatsTotal: 3, status: 'full' }), rideChat: (seeded) => (lines = seeded) });
    await api.rides.removeRider('sr5');
    expect(await api.rides.get('ride5')).toMatchObject({ status: 'open', members: [{ name: 'Kabir' }, { name: 'Aarav' }] });
    expect(lines.at(-1)).toMatchObject({ rideId: 'ride5', authorId: 'a_118', kind: 'removed' });
    expect((await api.rides.chatMessages('ride5')).at(-1)).toMatchObject({ kind: 'removed', from: 'Dev', mine: false });
    // Their bell item is theirs, never in my list.
    expect((await api.notifications.list()).filter((n) => n.kind === 'ride_removed' && n.body === 'Noida Sector 18')).toEqual([]);
    await expect(api.rides.removeRider('sr5')).rejects.toMatchObject({ code: 'conflict' }); // not accepted any more
  });

  it('a closed ride stays closed', async () => {
    const api = createMockApi({ signedIn: true, rides: withRide('ride5', { status: 'closed' }) });
    await api.rides.removeRider('sr4');
    expect((await api.rides.get('ride5')).status).toBe('closed');
  });

  it('only the host (404 for anyone else), only accepted riders (409), only before departure (409)', async () => {
    const api = createMockApi({ signedIn: true, seatRequests: plusRequests({ id: 'sr_dev', rideId: 'ride6', riderId: 'a_118', status: 'accepted' }) });
    await expect(api.rides.removeRider('sr_dev')).rejects.toMatchObject({ code: 'not_found' }); // Meera's ride
    await expect(api.rides.removeRider('sr2')).rejects.toMatchObject({ code: 'conflict' }); // only requested
    await expect(api.rides.removeRider('nope')).rejects.toMatchObject({ code: 'not_found' });
    const departed = createMockApi({ signedIn: true, rides: withRide('ride5', { departAt: new Date(Date.now() - 60_000).toISOString() }) });
    await expect(departed.rides.removeRider('sr4')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('a removed rider sees removed, can never ask again, and has no group chat', async () => {
    const api = createMockApi({ signedIn: true, seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'removed' }) });
    expect(await api.rides.get('ride2')).toMatchObject({ myRequest: 'removed', inGroupChat: false });
    await expect(api.rides.requestSeat('ride2')).rejects.toMatchObject({ code: 'forbidden', message: 'The host removed you from this ride' });
    await expect(api.rides.chat('ride2')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('mock Rides: the host leaves', () => {
  /** My Noida ride (Aarav accepted first, then Dev) with Riya waiting in a DM with me. */
  const hosting = (rides?: (rows: RideRow[]) => RideRow[]) => {
    const state = { lines: [] as RideChatRow[], requests: [] as SeatRequestRow[] };
    const api = createMockApi({
      signedIn: true,
      ...(rides ? { rides } : {}),
      seatRequests: (seeded) => (state.requests = [...seeded, { id: 'sr_riya', rideId: 'ride5', riderId: 'a_332', status: 'requested' }]),
      conversations: (rows) => [...rows, rideConversation('dm_riya', 'ride5', 'a_332', 'a_me'), rideConversation('dm_dev', 'ride5', 'a_118', 'a_me')],
      rideChat: (seeded) => (state.lines = seeded),
    });
    return { api, state };
  };

  it('the rider accepted first becomes the host: left + host events, full → open, I lose the chat', async () => {
    const { api, state } = hosting(withRide('ride5', { seatsTotal: 3, status: 'full' }));
    await api.rides.leave('ride5');
    expect(await api.rides.get('ride5')).toMatchObject({
      status: 'open', isMine: false, myRequest: 'none', inGroupChat: false, conversationId: null,
      members: [{ name: 'Aarav', isOrganizer: true, isMe: false }, { name: 'Dev', isOrganizer: false }],
    });
    expect(state.requests.find((r) => r.id === 'sr4')?.status).toBe('promoted');
    expect(state.lines.slice(-2).map((l) => [l.authorId, l.kind])).toEqual([['a_me', 'left'], ['a_451', 'host']]);
    await expect(api.rides.chat('ride5')).rejects.toMatchObject({ code: 'not_found' });
    expect((await api.rides.mine()).map((r) => r.id)).not.toContain('ride5');
  });

  it('declines waiting requests (host left) and my old DMs about it go read-only', async () => {
    const { api } = hosting();
    await api.rides.leave('ride5');
    const riya = await api.messages.get('dm_riya');
    expect(riya.subject).toMatchObject({ kind: 'ride', request: { id: 'sr_riya', status: 'declined', declinedBecauseHostLeft: true } });
    expect(riya.canReply).toBe(false);
    expect((await api.messages.get('dm_dev')).canReply).toBe(false); // Dev's still in, but I'm not the host
    await expect(api.messages.send('dm_riya', 'Sorry!')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('the old host may ask the new host for a seat: a new DM', async () => {
    const { api } = hosting();
    await api.rides.leave('ride5');
    const { conversationId } = await api.rides.requestSeat('ride5');
    expect(['dm_riya', 'dm_dev']).not.toContain(conversationId);
    const dm = await api.messages.get(conversationId);
    expect(dm).toMatchObject({ role: 'rider', other: { name: 'Aarav' }, canReply: true, subject: { request: { status: 'requested' } } });
    expect(await api.rides.get('ride5')).toMatchObject({ myRequest: 'requested', conversationId });
  });

  it('with nobody else in it, the ride is cancelled (and hidden everywhere)', async () => {
    const api = createMockApi({ signedIn: true });
    await api.rides.leave('ride3'); // Riya only asked
    expect((await api.rides.get('ride3')).status).toBe('cancelled');
    expect((await api.rides.list()).map((r) => r.id)).not.toContain('ride3');
    expect((await api.rides.mine()).map((r) => r.id)).not.toContain('ride3');
    expect((await api.messages.get('dm3')).subject).toMatchObject({ status: 'cancelled', request: { status: 'declined', declinedBecauseHostLeft: true } });
    await expect(api.rides.chat('ride3')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('409 once the ride has departed or is over', async () => {
    const departed = createMockApi({ signedIn: true, rides: withRide('ride5', { departAt: new Date(Date.now() - 60_000).toISOString() }) });
    await expect(departed.rides.leave('ride5')).rejects.toMatchObject({ code: 'conflict' });
    const completed = createMockApi({ signedIn: true, rides: withRide('ride5', { status: 'completed' }) });
    await expect(completed.rides.leave('ride5')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('a promoted rider who later left can ask for a seat again (promoted → requested)', async () => {
    const api = createMockApi({ signedIn: true, seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'promoted' }) });
    expect((await api.rides.get('ride2')).myRequest).toBe('none');
    await api.rides.requestSeat('ride2');
    expect((await api.rides.get('ride2')).myRequest).toBe('requested');
  });
});
