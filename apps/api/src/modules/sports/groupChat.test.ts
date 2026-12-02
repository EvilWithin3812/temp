import {
  conversation,
  match,
  matchChat,
  matchChatMessage,
  notification,
  type Conversation,
  type Match,
  type MatchChat,
  type MatchChatMessage,
} from '@circle/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, DEV, ISHAAN, KABIR, matchInput, MEERA, RIYA, type Harness } from '../../testing/harness';
import { MATCH_CHAT_HISTORY_MS } from './upcoming';

const HOUR = 60 * 60 * 1000;
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

/** Game group chats, leaving, removing players and the organizer leaving, end to end on the in-memory app. */
describe('game group chat, leaving and hand-over', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  /** playersTotal 6, organizer + 1 guest by default: 4 spots for players on the app. */
  const create = async (as: string, overrides: Record<string, unknown> = {}, inHours = 24) => {
    const res = await h.post('/api/sports/matches', as, matchInput(h, { playersTotal: 6, ...overrides }, inHours));
    expect(res.status).toBe(201);
    return match.parse(res.body);
  };
  const get = async (as: string, id: string): Promise<Match> => {
    const res = await h.get(`/api/sports/matches/${id}`, as);
    expect(res.status).toBe(200);
    return match.parse(res.body);
  };
  const dm = async (as: string, id: string): Promise<Conversation> => conversation.parse((await h.get(`/api/messages/${id}`, as)).body);
  const ask = (as: string, matchId: string) => h.post(`/api/sports/matches/${matchId}/requests`, as);
  /** "I'm in"; the request id as the organizer sees it in the DM. */
  const askAndGetRequest = async (player: string, organizer: string, matchId: string) => {
    const res = await ask(player, matchId);
    expect(res.status).toBe(200);
    const conversationId = res.body.conversationId as string;
    const c = await dm(organizer, conversationId);
    if (c.subject.kind !== 'match' || !c.subject.request) throw new Error('no request in the DM');
    return { conversationId, requestId: c.subject.request.id };
  };
  const act = (as: string, requestId: string, action: 'accept' | 'decline' | 'withdraw' | 'remove') =>
    h.post(`/api/sports/requests/${requestId}/${action}`, as);
  const join = async (player: string, organizer: string, matchId: string) => {
    const ids = await askAndGetRequest(player, organizer, matchId);
    expect((await act(organizer, ids.requestId, 'accept')).status).toBe(204);
    return ids;
  };
  const leave = (as: string, matchId: string) => h.post(`/api/sports/matches/${matchId}/leave`, as);
  const chat = async (as: string, matchId: string): Promise<MatchChat> => {
    const res = await h.get(`/api/sports/matches/${matchId}/chat`, as);
    expect(res.status).toBe(200);
    return matchChat.parse(res.body);
  };
  const chats = async (as: string): Promise<MatchChat[]> => matchChat.array().parse((await h.get('/api/sports/chats', as)).body);
  const lines = async (as: string, matchId: string): Promise<MatchChatMessage[]> => {
    const res = await h.get(`/api/sports/matches/${matchId}/chat/messages`, as);
    expect(res.status).toBe(200);
    return matchChatMessage.array().parse(res.body);
  };
  const say = (as: string, matchId: string, text = 'Bringing a ball') => h.post(`/api/sports/matches/${matchId}/chat/messages`, as, { text });
  const summary = (ls: MatchChatMessage[]) => ls.map((m) => [m.kind, m.from, m.mine, m.text]);
  const bell = async (as: string) => notification.array().parse((await h.get('/api/notifications', as)).body);
  /** 404 on every group chat endpoint. */
  const expectNoChat = async (as: string, matchId: string) => {
    for (const res of [
      await h.get(`/api/sports/matches/${matchId}/chat`, as),
      await h.get(`/api/sports/matches/${matchId}/chat/messages`, as),
      await say(as, matchId),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  };

  describe('the game page', () => {
    it('shows the organizer, accepted players (first names) and guests; request ids for the organizer only', async () => {
      const m = await create(KABIR, { playersAlreadyIn: 3 });
      expect(m).toMatchObject({ members: [{ name: 'Kabir', isOrganizer: true, isMe: true }], guests: 2, playersIn: 3, inGroupChat: true });
      await join(RIYA, KABIR, m.id);
      const asPlayer = await get(RIYA, m.id);
      expect(asPlayer).toMatchObject({
        playersIn: 4,
        myRequest: 'accepted',
        inGroupChat: true,
        members: [
          { name: 'Kabir', isOrganizer: true, isMe: false },
          { name: 'Riya', isOrganizer: false, isMe: true },
        ],
      });
      expect(asPlayer.members.every((x) => x.requestId === undefined)).toBe(true);
      expect((await get(KABIR, m.id)).members[1]).toEqual({ name: 'Riya', isOrganizer: false, isMe: false, requestId: expect.any(String) });
      expect(await get(AARAV, m.id)).toMatchObject({ myRequest: 'none', inGroupChat: false });
      expect((await h.get(`/api/sports/matches/${UNKNOWN}`, AARAV)).status).toBe(404);
    });
  });

  describe('membership', () => {
    it('the organizer alone can open an empty chat', async () => {
      const m = await create(KABIR);
      expect(await chat(KABIR, m.id)).toEqual({
        matchId: m.id,
        match: { sport: 'Badminton', startsAt: m.startsAt, playersTotal: 6, playersIn: 2, status: 'recruiting' },
        members: [{ name: 'Kabir', isOrganizer: true, isMe: true }],
        amOrganizer: true,
        lastMessage: null,
        unread: 0,
        updatedAt: expect.any(String),
        canSend: true,
      });
      expect(await lines(KABIR, m.id)).toEqual([]);
      expect((await chats(KABIR)).map((x) => x.matchId)).toEqual([m.id]);
    });

    it('accepting a player adds them (a joined line); waiting, declined and strangers get 404', async () => {
      const m = await create(KABIR);
      const riya = await askAndGetRequest(RIYA, KABIR, m.id);
      const meera = await askAndGetRequest(MEERA, KABIR, m.id);
      await expectNoChat(RIYA, m.id); // still waiting
      expect((await act(KABIR, riya.requestId, 'accept')).status).toBe(204);
      expect((await act(KABIR, meera.requestId, 'decline')).status).toBe(204);
      expect(summary(await lines(RIYA, m.id))).toEqual([['joined', 'Riya', true, null]]);
      expect(summary(await lines(KABIR, m.id))).toEqual([['joined', 'Riya', false, null]]);
      await expectNoChat(MEERA, m.id);
      await expectNoChat(AARAV, m.id);
      await expectNoChat(AARAV, UNKNOWN);
      expect(await chat(RIYA, m.id)).toMatchObject({ amOrganizer: false, match: { playersIn: 3 } });
    });

    it('messages, unread counts and the read cursor', async () => {
      const m = await create(KABIR);
      await join(RIYA, KABIR, m.id);
      expect((await say(RIYA, m.id, 'Court 2?')).status).toBe(201);
      h.clock.advance(1000);
      expect((await say(KABIR, m.id, 'Yes, court 2')).status).toBe(201);
      expect((await chats(RIYA))[0]).toMatchObject({ unread: 1, lastMessage: { kind: 'text', from: 'Kabir', mine: false, text: 'Yes, court 2' } });
      expect(summary(await lines(RIYA, m.id))).toEqual([
        ['joined', 'Riya', true, null],
        ['text', 'Riya', true, 'Court 2?'],
        ['text', 'Kabir', false, 'Yes, court 2'],
      ]);
      expect((await chats(RIYA))[0]!.unread).toBe(0);
      expect((await chats(KABIR))[0]!.unread).toBe(2); // the line about Riya joining, and her message
      expect((await say(RIYA, m.id, '   ')).status).toBe(400);
    });

    it('turns read-only 2 h after the start and leaves the list after 7 days', async () => {
      const m = await create(KABIR, {}, 1);
      await join(RIYA, KABIR, m.id);
      h.clock.advance(3 * HOUR);
      expect((await chat(RIYA, m.id)).canSend).toBe(false);
      const late = await say(RIYA, m.id);
      expect(late.status).toBe(409);
      expect(late.body.error.code).toBe('conflict');
      h.clock.advance(MATCH_CHAT_HISTORY_MS);
      expect(await chats(RIYA)).toEqual([]);
    });
  });

  describe('a player leaves', () => {
    it('frees the spot (full → recruiting), leaves the chat with a line, and can ask again', async () => {
      const m = await create(KABIR, { playersTotal: 3, playersAlreadyIn: 1 });
      await join(RIYA, KABIR, m.id);
      await join(MEERA, KABIR, m.id);
      expect((await get(KABIR, m.id)).status).toBe('full');

      expect((await leave(RIYA, m.id)).status).toBe(204);
      expect(await get(KABIR, m.id)).toMatchObject({ status: 'recruiting', playersIn: 2 });
      expect(await get(RIYA, m.id)).toMatchObject({ myRequest: 'none', inGroupChat: false });
      await expectNoChat(RIYA, m.id);
      expect(summary(await lines(MEERA, m.id)).at(-1)).toEqual(['left', 'Riya', false, null]);

      // Ask again: a new request in the same DM.
      expect((await ask(RIYA, m.id)).status).toBe(200);
      expect((await get(RIYA, m.id)).myRequest).toBe('requested');
    });

    it('is refused for someone without a spot, after the start, and for an unknown game', async () => {
      const m = await create(KABIR, {}, 1);
      await askAndGetRequest(RIYA, KABIR, m.id);
      expect((await leave(RIYA, m.id)).status).toBe(409); // only asked
      expect((await leave(AARAV, m.id)).status).toBe(409);
      await join(MEERA, KABIR, m.id);
      h.clock.advance(2 * HOUR);
      expect((await leave(MEERA, m.id)).status).toBe(409); // already started
      expect((await leave(MEERA, UNKNOWN)).status).toBe(404);
    });
  });

  describe('the organizer removes a player', () => {
    it('frees the spot, adds a removed line, rings the player, and they can never ask again', async () => {
      const m = await create(KABIR, { playersTotal: 3, playersAlreadyIn: 1 });
      const riya = await join(RIYA, KABIR, m.id);
      await join(MEERA, KABIR, m.id);
      expect((await act(KABIR, riya.requestId, 'remove')).status).toBe(204);
      expect(await get(KABIR, m.id)).toMatchObject({ status: 'recruiting', playersIn: 2 });
      expect(await get(RIYA, m.id)).toMatchObject({ myRequest: 'removed', inGroupChat: false });
      await expectNoChat(RIYA, m.id);
      expect(summary(await lines(KABIR, m.id)).at(-1)).toEqual(['removed', 'Riya', false, null]);
      expect((await bell(RIYA))[0]).toMatchObject({ kind: 'match_removed', title: 'You were removed from a game', href: `/messages/${riya.conversationId}` });
      const again = await ask(RIYA, m.id);
      expect(again.status).toBe(403);
      expect(again.body.error.code).toBe('forbidden');
      // Removed is final.
      expect((await act(KABIR, riya.requestId, 'remove')).status).toBe(409);
    });

    it('only the organizer can remove (404 for anyone else), and only an accepted player (409)', async () => {
      const m = await create(KABIR);
      const riya = await join(RIYA, KABIR, m.id);
      const meera = await askAndGetRequest(MEERA, KABIR, m.id);
      expect((await act(AARAV, riya.requestId, 'remove')).status).toBe(404);
      expect((await act(RIYA, riya.requestId, 'remove')).status).toBe(404);
      expect((await act(KABIR, meera.requestId, 'remove')).status).toBe(409);
    });
  });

  describe('the organizer leaves', () => {
    it('hands the game to the player accepted first, declines the waiting, and keeps the guests', async () => {
      const m = await create(KABIR, { playersTotal: 6, playersAlreadyIn: 3 }); // Kabir + 2 guests
      const riya = await join(RIYA, KABIR, m.id);
      h.clock.advance(1000);
      await join(MEERA, KABIR, m.id);
      const waiting = await askAndGetRequest(AARAV, KABIR, m.id);
      expect((await get(KABIR, m.id)).playersIn).toBe(5);

      expect((await leave(KABIR, m.id)).status).toBe(204);

      // Riya organizes now; Kabir is out; the guests stay counted (5 - Kabir = 4).
      expect(await get(RIYA, m.id)).toMatchObject({
        isMine: true,
        playersIn: 4,
        guests: 2,
        organizer: { name: 'Riya' },
        members: [
          { name: 'Riya', isOrganizer: true, isMe: true },
          { name: 'Meera', isOrganizer: false, isMe: false, requestId: expect.any(String) },
        ],
      });
      expect(await get(KABIR, m.id)).toMatchObject({ isMine: false, myRequest: 'none', inGroupChat: false, conversationId: null });
      await expectNoChat(KABIR, m.id);
      expect(summary(await lines(MEERA, m.id)).slice(-2)).toEqual([
        ['left', 'Kabir', false, null],
        ['host', 'Riya', false, null],
      ]);
      expect(await chat(RIYA, m.id)).toMatchObject({ amOrganizer: true });

      // Aarav was waiting: declined because the organizer left, told in his DM with Kabir, which is now read-only.
      const old = await dm(AARAV, waiting.conversationId);
      expect(old.subject).toMatchObject({ kind: 'match', request: { status: 'declined', declinedBecauseHostLeft: true } });
      expect(old.canReply).toBe(false);
      const blocked = await h.post(`/api/messages/${waiting.conversationId}/messages`, AARAV, { text: 'Still on?' });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.message).toMatch(/new organizer/);
      expect((await bell(AARAV))[0]).toMatchObject({ kind: 'match_declined', href: `/messages/${waiting.conversationId}` });

      // Asking again goes to Riya, in a new DM; Riya can accept it.
      const fresh = await askAndGetRequest(AARAV, RIYA, m.id);
      expect(fresh.conversationId).not.toBe(waiting.conversationId);
      expect((await get(AARAV, m.id)).conversationId).toBe(fresh.conversationId);
      // The old DM with Kabir doesn't show the new request (no Accept / Decline for Kabir to fail on).
      for (const who of [KABIR, AARAV]) expect((await dm(who, waiting.conversationId)).subject).toMatchObject({ request: null });
      expect((await dm(RIYA, fresh.conversationId)).subject).toMatchObject({ request: { status: 'requested' } });
      expect((await act(RIYA, fresh.requestId, 'accept')).status).toBe(204);
      // Riya's old DM with Kabir (as a player) is read-only too.
      expect((await dm(RIYA, riya.conversationId)).canReply).toBe(false);
      // Kabir can't decide on the game any more.
      expect((await act(KABIR, fresh.requestId, 'remove')).status).toBe(404);
    });

    it('cancels the game when no accepted player is left, and hides it', async () => {
      const m = await create(KABIR, { playersAlreadyIn: 3 });
      const waiting = await askAndGetRequest(RIYA, KABIR, m.id);
      expect((await leave(KABIR, m.id)).status).toBe(204);
      expect((await get(KABIR, m.id)).status).toBe('cancelled');
      const list = match.array().parse((await h.get('/api/sports/matches', AARAV)).body);
      expect(list.map((x) => x.id)).not.toContain(m.id);
      await expectNoChat(KABIR, m.id);
      expect((await dm(RIYA, waiting.conversationId)).subject).toMatchObject({ request: { status: 'declined', declinedBecauseHostLeft: true } });
      expect((await ask(RIYA, m.id)).status).toBe(409);
    });

    it('a former organizer can ask to join again as a player', async () => {
      const m = await create(KABIR);
      await join(RIYA, KABIR, m.id);
      await join(MEERA, KABIR, m.id); // Meera stays, so the game goes on
      expect((await leave(RIYA, m.id)).status).toBe(204);
      expect((await leave(KABIR, m.id)).status).toBe(204);
      const back = await askAndGetRequest(KABIR, MEERA, m.id);
      expect((await act(MEERA, back.requestId, 'accept')).status).toBe(204);
      expect(await get(KABIR, m.id)).toMatchObject({ myRequest: 'accepted', inGroupChat: true });
    });

    it('a promoted player who leaves later can ask again', async () => {
      const m = await create(KABIR);
      await join(RIYA, KABIR, m.id);
      await join(DEV, KABIR, m.id);
      expect((await leave(KABIR, m.id)).status).toBe(204); // Riya organizes
      expect((await leave(RIYA, m.id)).status).toBe(204); // Dev organizes
      expect((await get(DEV, m.id)).isMine).toBe(true);
      const back = await askAndGetRequest(RIYA, DEV, m.id);
      expect(back.requestId).toBeTruthy();
    });

    it('races: concurrent leaves and accepts never leave two organizers or an overfull game', async () => {
      const m = await create(KABIR, { playersTotal: 4, playersAlreadyIn: 1 });
      await join(RIYA, KABIR, m.id);
      const waiting = await Promise.all([ISHAAN, MEERA, AARAV].map((p) => askAndGetRequest(p, KABIR, m.id)));
      await Promise.all([leave(KABIR, m.id), ...waiting.map((w) => act(KABIR, w.requestId, 'accept')), leave(RIYA, m.id)]);
      const after = await get(AARAV, m.id);
      expect(after.playersIn).toBeLessThanOrEqual(after.playersTotal);
      const organizers = (after.status === 'cancelled' ? [] : after.members).filter((x) => x.isOrganizer);
      expect(organizers.length).toBeLessThanOrEqual(1);
    });
  });

  it('responses never carry an enrollment number, email or author id', async () => {
    const m = await create(KABIR);
    await join(RIYA, KABIR, m.id);
    await say(RIYA, m.id);
    await leave(KABIR, m.id);
    const all = JSON.stringify([await get(RIYA, m.id), await chat(RIYA, m.id), await lines(RIYA, m.id), await chats(RIYA)]);
    expect(all).not.toMatch(/E\d{2}[A-Z]{3}U\d{4}|@bennett|authorId|author_id/i);
  });
});
