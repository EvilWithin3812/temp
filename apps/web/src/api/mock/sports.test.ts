import { describe, expect, it } from 'vitest';
import { MATCH_LIST_GRACE_MS } from '@circle/shared';
import { createMockApi } from './index';
import type { JoinRequestRow, MatchRow } from './seed';

/** A clock the test moves forward. */
function clock() {
  let t = Date.now();
  return { now: () => new Date(t), advance: (ms: number) => { t += ms; } };
}

const matchSubject = async (api: ReturnType<typeof createMockApi>, conversationId: string) => {
  const c = await api.messages.get(conversationId);
  if (c.subject.kind !== 'match') throw new Error('expected a match DM');
  return { ...c, subject: c.subject };
};

describe('mock Sports: list', () => {
  it('lists recruiting matches first and full ones last', async () => {
    const api = createMockApi({ signedIn: true });
    const list = await api.sports.list();
    expect(list.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(list.at(-1)).toMatchObject({ sport: 'Table tennis', status: 'full', playersIn: 2, playersTotal: 2 });
  });

  it('shows the organizer by display name only, and my side of each match', async () => {
    const api = createMockApi({ signedIn: true });
    const [badminton, , cricket] = await api.sports.list();
    expect(badminton).toMatchObject({ organizer: { name: 'Aarav' }, isMine: false, myRequest: 'none', conversationId: null });
    expect(cricket).toMatchObject({ organizer: { name: 'Kabir' }, isMine: true, myRequest: 'none', conversationId: null });
    expect(JSON.stringify(await api.sports.list())).not.toMatch(/E\d{2}[A-Z]{4}\d{4}|@/);
  });

  it('drops matches more than 2 h past their start', async () => {
    const c = clock();
    const api = createMockApi({ signedIn: true, now: c.now });
    const football = (await api.sports.list()).find((m) => m.id === 'm2')!;
    c.advance(new Date(football.startsAt).getTime() - c.now().getTime() + MATCH_LIST_GRACE_MS + 1000);
    expect((await api.sports.list()).map((m) => m.id)).not.toContain('m2');
  });

  it('creates my match, recruiting, with the players I already have', async () => {
    const api = createMockApi({ signedIn: true });
    const m = await api.sports.create({ sport: 'Padel', startsAt: new Date(Date.now() + 3_600_000).toISOString(), playersTotal: 4, playersAlreadyIn: 2 });
    expect(m).toMatchObject({ isMine: true, status: 'recruiting', playersIn: 2, myRequest: 'none', conversationId: null });
    expect((await api.sports.mine()).map((x) => x.id)).toContain(m.id);
  });
});

describe('mock Sports: join requests (player)', () => {
  it("I'm in opens one DM with the organizer and files a request; repeating is idempotent", async () => {
    const api = createMockApi({ signedIn: true });
    const a = await api.sports.requestToJoin('m1');
    const b = await api.sports.requestToJoin('m1');
    expect(b.conversationId).toBe(a.conversationId);
    const c = await matchSubject(api, a.conversationId);
    expect(c.role).toBe('player');
    expect(c.other).toEqual({ name: 'Aarav' }); // no enrollment in a Sports DM
    expect(c.subject).toMatchObject({ id: 'm1', sport: 'Badminton', playersIn: 3, playersTotal: 4, request: { status: 'requested' } });
    const m1 = (await api.sports.list()).find((m) => m.id === 'm1');
    expect(m1).toMatchObject({ myRequest: 'requested', conversationId: a.conversationId });
    expect((await api.messages.list()).map((x) => x.id)).toContain(a.conversationId);
  });

  it("can't request my own match (403) or a full one (409)", async () => {
    const api = createMockApi({ signedIn: true });
    await expect(api.sports.requestToJoin('m3')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(api.sports.requestToJoin('m4')).rejects.toMatchObject({ code: 'conflict' });
    await expect(api.sports.requestToJoin('nope')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('withdraws a pending request, shows none, and can ask again in the same DM', async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.sports.requestToJoin('m2');
    const { subject } = await matchSubject(api, conversationId);
    await api.sports.withdrawRequest(subject.request!.id);
    expect((await matchSubject(api, conversationId)).subject.request?.status).toBe('withdrawn');
    expect((await api.sports.list()).find((m) => m.id === 'm2')?.myRequest).toBe('none');
    await expect(api.sports.withdrawRequest(subject.request!.id)).rejects.toMatchObject({ code: 'conflict' });

    const again = await api.sports.requestToJoin('m2');
    expect(again.conversationId).toBe(conversationId);
    expect((await matchSubject(api, conversationId)).subject.request).toEqual({ id: subject.request!.id, status: 'requested' });
  });

  it("can't decide on my own request, nor withdraw someone else's", async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.sports.requestToJoin('m1');
    const { subject } = await matchSubject(api, conversationId);
    await expect(api.sports.decideRequest(subject.request!.id, 'accept')).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.sports.withdrawRequest('jr1')).rejects.toMatchObject({ code: 'not_found' }); // Riya's
  });

  it('messages the organizer of a full match without a request', async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.sports.messageOrganizer('m4');
    const c = await matchSubject(api, conversationId);
    expect(c).toMatchObject({ role: 'player', other: { name: 'Ishaan' }, subject: { status: 'full', request: null } });
    expect((await api.sports.messageOrganizer('m4')).conversationId).toBe(conversationId);
    expect((await api.sports.list()).find((m) => m.id === 'm4')).toMatchObject({ myRequest: 'none', conversationId });
    await expect(api.sports.messageOrganizer('m3')).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('mock Sports: deciding (organizer)', () => {
  it("shows Riya's request on my Cricket in a DM with her name only", async () => {
    const api = createMockApi({ signedIn: true });
    const c = await matchSubject(api, 'dm2');
    expect(c).toMatchObject({ role: 'organizer', other: { name: 'Riya' }, unread: 1, subject: { id: 'm3', request: { id: 'jr1', status: 'requested' } } });
    expect(c.other.enrollment).toBeUndefined();
    expect(c.lastMessage).toMatchObject({ text: 'Can I join? I bowl medium pace.', mine: false });
  });

  it('accept fills one spot and is answered only once', async () => {
    const api = createMockApi({ signedIn: true });
    await api.sports.decideRequest('jr1', 'accept');
    const { subject } = await matchSubject(api, 'dm2');
    expect(subject).toMatchObject({ playersIn: 6, status: 'recruiting', request: { status: 'accepted' } });
    await expect(api.sports.decideRequest('jr1', 'decline')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('decline leaves the spots alone', async () => {
    const api = createMockApi({ signedIn: true });
    await api.sports.decideRequest('jr1', 'decline');
    expect((await matchSubject(api, 'dm2')).subject).toMatchObject({ playersIn: 5, request: { status: 'declined' } });
  });

  it('the last spot makes the match full, and it sorts last', async () => {
    // 6 + Dev (accepted) = 7 of 8.
    const oneLeft = (rows: MatchRow[]) => rows.map((m) => (m.id === 'm3' ? { ...m, playersAlreadyIn: 6 } : m));
    const api = createMockApi({ signedIn: true, matches: oneLeft });
    await api.sports.decideRequest('jr1', 'accept');
    expect((await matchSubject(api, 'dm2')).subject).toMatchObject({ playersIn: 8, status: 'full' });
    const list = await api.sports.list();
    expect(list.map((m) => m.id)).toEqual(['m1', 'm2', 'm4', 'm3']); // full ones last, soonest first
    expect(list.at(-1)).toMatchObject({ id: 'm3', status: 'full' });
  });

  it('accept is refused once the match is full; decline still works', async () => {
    const full = (rows: MatchRow[]) => rows.map((m) => (m.id === 'm3' ? { ...m, playersAlreadyIn: 7, status: 'full' as const } : m));
    const api = createMockApi({ signedIn: true, matches: full });
    await expect(api.sports.decideRequest('jr1', 'accept')).rejects.toMatchObject({ code: 'conflict' });
    await api.sports.decideRequest('jr1', 'decline');
    expect((await matchSubject(api, 'dm2')).subject.request?.status).toBe('declined');
  });

  it('a declined player sees declined, can ask again while recruiting, not once full', async () => {
    const declined = (rows: JoinRequestRow[]) => [
      ...rows,
      { id: 'jr_m1', matchId: 'm1', playerId: 'a_me', status: 'declined' as const },
      { id: 'jr_m4', matchId: 'm4', playerId: 'a_me', status: 'declined' as const },
    ];
    const api = createMockApi({ signedIn: true, joinRequests: declined });
    const list = await api.sports.list();
    expect(list.find((m) => m.id === 'm1')?.myRequest).toBe('declined');
    expect(list.find((m) => m.id === 'm4')?.myRequest).toBe('declined');

    const { conversationId } = await api.sports.requestToJoin('m1');
    expect((await matchSubject(api, conversationId)).subject.request).toEqual({ id: 'jr_m1', status: 'requested' });
    await expect(api.sports.requestToJoin('m4')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('an accepted player sees the match in mine(); requesting again just returns the DM', async () => {
    const accepted = (rows: JoinRequestRow[]) => [...rows, { id: 'jr_m2', matchId: 'm2', playerId: 'a_me', status: 'accepted' as const }];
    const api = createMockApi({ signedIn: true, joinRequests: accepted });
    expect((await api.sports.mine()).map((m) => m.id)).toEqual(['m2', 'm3']);
    const { conversationId } = await api.sports.requestToJoin('m2');
    expect((await matchSubject(api, conversationId)).subject.request?.status).toBe('accepted');
  });

  it('lists my upcoming matches (organizing or accepted) for Plans, soonest first', async () => {
    const api = createMockApi({ signedIn: true });
    expect((await api.sports.mine()).map((m) => m.id)).toEqual(['m3']);
  });
});
