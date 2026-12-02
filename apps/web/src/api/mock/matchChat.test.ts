import { describe, expect, it } from 'vitest';
import { createMockApi } from './index';
import type { ConversationRow, JoinRequestRow, MatchChatRow, MatchRow } from './seed';

/**
 * Game group chats and the sports rules around them (docs/TECH.md → State machines → Game group
 * chat, Join request): members = organizer + accepted players; joined / left / removed / host
 * events; hand-over to the player accepted first; removed is final; guests stay counted. The twin
 * of `rideChat.test.ts`.
 */

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;
const HOUR = 3_600_000;

const withMatch = (matchId: string, patch: Partial<MatchRow>) => (rows: MatchRow[]) =>
  rows.map((m) => (m.id === matchId ? { ...m, ...patch } : m));
const plusRequests = (...extra: JoinRequestRow[]) => (rows: JoinRequestRow[]) => [...rows, ...extra];
const matchConversation = (id: string, matchId: string, starterId: string, ownerId: string): ConversationRow =>
  ({ id, subject: { kind: 'match', matchId }, starterId, ownerId, createdAt: new Date().toISOString(), readCount: {} });
/** A clock the test moves forward (so sent times and read cursors differ). */
function clock(start = Date.now()) {
  let t = start;
  return { now: () => new Date(t), advance: (ms: number) => void (t += ms) };
}
/** I'm in Meera's Football (accepted), with our DM. */
const playing = (extra: Parameters<typeof createMockApi>[0] = {}) => createMockApi({
  signedIn: true,
  joinRequests: plusRequests({ id: 'jr_me', matchId: 'm2', playerId: 'a_me', status: 'accepted', decidedAt: new Date(Date.now() - HOUR).toISOString() }),
  conversations: (rows) => [...rows, matchConversation('dm_fb', 'm2', 'a_me', 'a_213')],
  ...extra,
});

describe('mock Sports: one game', () => {
  it('shows members by first name only (organizer first), guests, and my side', async () => {
    const api = createMockApi({ signedIn: true });
    expect(await api.sports.get('m3')).toMatchObject({
      isMine: true, playersIn: 5, guests: 3, inGroupChat: true,
      members: [{ name: 'Kabir', isOrganizer: true, isMe: true }, { name: 'Dev', isOrganizer: false, isMe: false, requestId: 'jr2' }],
    });
    // requestId only reaches the organizer.
    const m1 = await api.sports.get('m1');
    expect(m1).toMatchObject({ members: [{ name: 'Aarav', isOrganizer: true }], guests: 2, inGroupChat: false, myRequest: 'none' });
    const json = JSON.stringify(await api.sports.list());
    expect(json).not.toMatch(ENROLLMENT);
    expect(json).not.toMatch(/@|"course"|"year"/);
    await expect(api.sports.get('nope')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('mock game group chats: reading', () => {
  it('lists the chats I am in with unread counts and first names only', async () => {
    const api = playing({
      matchChat: (rows) => [...rows, { id: 'mc_x', matchId: 'm2', authorId: 'a_213', kind: 'text', text: 'Bring water', sentAt: new Date().toISOString() }],
    });
    const chats = await api.sports.chats();
    expect(chats.map((c) => [c.matchId, c.unread, c.amOrganizer])).toEqual([['m2', 1, false], ['m3', 0, true]]);
    expect(chats[0]).toMatchObject({
      match: { sport: 'Football', status: 'recruiting', playersTotal: 10, playersIn: 8 },
      members: [{ name: 'Meera', isOrganizer: true, isMe: false }, { name: 'Kabir', isOrganizer: false, isMe: true }],
      lastMessage: { kind: 'text', from: 'Meera', mine: false, text: 'Bring water' },
      canSend: true,
    });
    expect(chats[0]!.members.some((m) => m.requestId)).toBe(false);
    expect(chats[1]!.members.map((m) => m.requestId)).toEqual([undefined, 'jr2']);
    const json = JSON.stringify(chats);
    expect(json).not.toMatch(ENROLLMENT);
    expect(json).not.toMatch(/@|a_\d|a_me|"course"|"year"/);
  });

  it('reads lines oldest first and marks the chat read', async () => {
    const api = createMockApi({ signedIn: true, matchChat: (rows) => [...rows, { id: 'mc_x', matchId: 'm3', authorId: 'a_118', kind: 'text', text: 'On my way', sentAt: new Date().toISOString() }] });
    expect((await api.sports.chat('m3')).unread).toBe(1);
    const lines = await api.sports.chatMessages('m3');
    expect(lines.map((m) => [m.kind, m.from, m.mine])).toEqual([['joined', 'Dev', false], ['text', 'Dev', false], ['text', 'Kabir', true], ['text', 'Dev', false]]);
    expect((await api.sports.chat('m3')).unread).toBe(0);
  });

  it('is not found for anyone outside it, a cancelled game or an unknown one', async () => {
    const api = createMockApi({ signedIn: true, matches: withMatch('m3', { status: 'cancelled' }) });
    await expect(api.sports.chat('m1')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.sports.chatMessages('m1')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.sports.sendChat('m1', 'hi')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.sports.chat('m3')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.sports.chat('nope')).rejects.toMatchObject({ code: 'not_found' });
    expect(await api.sports.chats()).toEqual([]);
    expect((await api.sports.get('m3')).inGroupChat).toBe(false);
  });

  it('keeps a chat listed for 7 days after the start, read-only once 2 h past', async () => {
    const c = clock();
    const api = createMockApi({ signedIn: true, now: c.now });
    c.advance(4 * 24 * HOUR); // m3 (day 3, 16:00) started more than 2 h ago, whatever the time now
    expect((await api.sports.chat('m3')).canSend).toBe(false);
    await expect(api.sports.sendChat('m3', 'GG')).rejects.toMatchObject({ code: 'conflict' });
    c.advance(8 * 24 * HOUR);
    expect((await api.sports.chats()).map((x) => x.matchId)).not.toContain('m3');
  });
});

describe('mock game group chats: writing and joining', () => {
  it('sends as me, first name only', async () => {
    const api = createMockApi({ signedIn: true });
    const sent = await api.sports.sendChat('m3', '  Nets at 4  ');
    expect(sent).toMatchObject({ matchId: 'm3', kind: 'text', from: 'Kabir', mine: true, text: 'Nets at 4' });
    expect(await api.sports.chat('m3')).toMatchObject({ unread: 0, lastMessage: { id: sent.id }, updatedAt: sent.sentAt });
    await expect(api.sports.sendChat('m3', '   ')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('accepting a player adds them with a joined event', async () => {
    const api = createMockApi({ signedIn: true });
    await api.sports.decideRequest('jr1', 'accept');
    expect((await api.sports.chat('m3')).members.map((m) => m.name)).toEqual(['Kabir', 'Dev', 'Riya']);
    expect((await api.sports.chatMessages('m3')).at(-1)).toMatchObject({ kind: 'joined', from: 'Riya', text: null });
  });
});

describe('mock Sports: a player leaves', () => {
  it('accepted → left: frees the spot (full → recruiting), a left event, and I lose the chat', async () => {
    let lines: MatchChatRow[] = [];
    const api = playing({ matches: withMatch('m2', { playersTotal: 8, status: 'full' }), matchChat: (seeded) => (lines = seeded) });
    expect((await api.sports.get('m2')).playersIn).toBe(8);
    await api.sports.leave('m2');
    expect(await api.sports.get('m2')).toMatchObject({ status: 'recruiting', playersIn: 7, myRequest: 'none', inGroupChat: false });
    expect(lines.at(-1)).toMatchObject({ matchId: 'm2', authorId: 'a_me', kind: 'left' });
    await expect(api.sports.chat('m2')).rejects.toMatchObject({ code: 'not_found' });
    // Left: I can ask again, in the same DM.
    expect((await api.sports.requestToJoin('m2')).conversationId).toBe('dm_fb');
  });

  it('409 unless I am in it and it has not started', async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.sports.leave('m1')).rejects.toMatchObject({ code: 'conflict' });
    const started = playing({ matches: withMatch('m2', { startsAt: new Date(Date.now() - 60_000).toISOString() }) });
    await expect(started.sports.leave('m2')).rejects.toMatchObject({ code: 'conflict' });
    await expect(api.sports.leave('nope')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('mock Sports: removing a player (organizer)', () => {
  it('accepted → removed: frees the spot (full → recruiting), adds a removed event', async () => {
    let lines: MatchChatRow[] = [];
    const api = createMockApi({ signedIn: true, matches: withMatch('m3', { playersTotal: 5, status: 'full' }), matchChat: (seeded) => (lines = seeded) });
    await api.sports.removePlayer('jr2');
    expect(await api.sports.get('m3')).toMatchObject({ status: 'recruiting', playersIn: 4, members: [{ name: 'Kabir' }] });
    expect(lines.at(-1)).toMatchObject({ matchId: 'm3', authorId: 'a_118', kind: 'removed' });
    expect((await api.sports.chatMessages('m3')).at(-1)).toMatchObject({ kind: 'removed', from: 'Dev', mine: false });
    // Their bell item is theirs, never in my list.
    expect((await api.notifications.list()).filter((n) => n.kind === 'match_removed' && n.body === 'Cricket')).toEqual([]);
    await expect(api.sports.removePlayer('jr2')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('only the organizer (404), only accepted players (409), only before the start (409)', async () => {
    const api = playing();
    await expect(api.sports.removePlayer('jr_me')).rejects.toMatchObject({ code: 'not_found' }); // Meera's game
    await expect(api.sports.removePlayer('jr1')).rejects.toMatchObject({ code: 'conflict' }); // only requested
    await expect(api.sports.removePlayer('nope')).rejects.toMatchObject({ code: 'not_found' });
    const started = createMockApi({ signedIn: true, matches: withMatch('m3', { startsAt: new Date(Date.now() - 60_000).toISOString() }) });
    await expect(started.sports.removePlayer('jr2')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('a removed player sees removed, can never ask again, and has no group chat', async () => {
    const api = createMockApi({ signedIn: true, joinRequests: plusRequests({ id: 'jr_me', matchId: 'm2', playerId: 'a_me', status: 'removed' }) });
    expect(await api.sports.get('m2')).toMatchObject({ myRequest: 'removed', inGroupChat: false });
    await expect(api.sports.requestToJoin('m2')).rejects.toMatchObject({ code: 'forbidden', message: 'The organizer removed you from this game' });
    await expect(api.sports.chat('m2')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('mock Sports: the organizer leaves', () => {
  /** My Cricket: Dev accepted, Riya waiting (dm2), plus a DM with Dev. */
  const organizing = (matches?: (rows: MatchRow[]) => MatchRow[]) => {
    const state = { lines: [] as MatchChatRow[], requests: [] as JoinRequestRow[] };
    const api = createMockApi({
      signedIn: true,
      ...(matches ? { matches } : {}),
      joinRequests: (seeded) => (state.requests = seeded),
      conversations: (rows) => [...rows, matchConversation('dm_dev', 'm3', 'a_118', 'a_me')],
      matchChat: (seeded) => (state.lines = seeded),
    });
    return { api, state };
  };

  it('the player accepted first becomes the organizer: left + host events, guests stay counted', async () => {
    const { api, state } = organizing(withMatch('m3', { playersTotal: 5, status: 'full' }));
    await api.sports.leave('m3');
    expect(await api.sports.get('m3')).toMatchObject({
      status: 'recruiting', isMine: false, myRequest: 'none', inGroupChat: false, conversationId: null,
      organizer: { name: 'Dev' }, members: [{ name: 'Dev', isOrganizer: true, isMe: false }], guests: 3, playersIn: 4,
    });
    expect(state.requests.find((r) => r.id === 'jr2')?.status).toBe('promoted');
    expect(state.lines.slice(-2).map((l) => [l.authorId, l.kind])).toEqual([['a_me', 'left'], ['a_118', 'host']]);
    await expect(api.sports.chat('m3')).rejects.toMatchObject({ code: 'not_found' });
    expect((await api.sports.mine()).map((m) => m.id)).not.toContain('m3');
  });

  it('declines waiting requests (host left) and my old DMs about it go read-only', async () => {
    const { api } = organizing();
    await api.sports.leave('m3');
    const riya = await api.messages.get('dm2');
    expect(riya.subject).toMatchObject({ kind: 'match', request: { id: 'jr1', status: 'declined', declinedBecauseHostLeft: true } });
    expect(riya.canReply).toBe(false);
    expect((await api.messages.get('dm_dev')).canReply).toBe(false);
    await expect(api.messages.send('dm2', 'Sorry!')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('the old organizer may ask the new one to join: a new DM', async () => {
    const { api } = organizing();
    await api.sports.leave('m3');
    const { conversationId } = await api.sports.requestToJoin('m3');
    expect(['dm2', 'dm_dev']).not.toContain(conversationId);
    expect(await api.messages.get(conversationId)).toMatchObject({ role: 'player', other: { name: 'Dev' }, canReply: true });
  });

  it('with nobody else in it, the game is cancelled (and hidden everywhere)', async () => {
    const api = createMockApi({ signedIn: true, joinRequests: (rows) => rows.filter((r) => r.id !== 'jr2') });
    await api.sports.leave('m3');
    expect((await api.sports.get('m3')).status).toBe('cancelled');
    expect((await api.sports.list()).map((m) => m.id)).not.toContain('m3');
    expect((await api.sports.mine()).map((m) => m.id)).not.toContain('m3');
    expect((await api.messages.get('dm2')).subject).toMatchObject({ status: 'cancelled', request: { status: 'declined', declinedBecauseHostLeft: true } });
    await expect(api.sports.chat('m3')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('409 once the game has started or is over', async () => {
    const started = createMockApi({ signedIn: true, matches: withMatch('m3', { startsAt: new Date(Date.now() - 60_000).toISOString() }) });
    await expect(started.sports.leave('m3')).rejects.toMatchObject({ code: 'conflict' });
    const played = createMockApi({ signedIn: true, matches: withMatch('m3', { status: 'played' }) });
    await expect(played.sports.leave('m3')).rejects.toMatchObject({ code: 'conflict' });
  });
});
