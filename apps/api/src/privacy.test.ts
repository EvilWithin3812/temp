import { NOTIFICATION_KINDS } from '@circle/shared';
import { describe, expect, it } from 'vitest';
import { DEV_ACCOUNTS } from './modules/accounts';
import { AARAV, createHarness, KABIR, listingInput, matchInput, MEERA, rideInput, RIYA } from './testing/harness';

const ENROLLMENT = /[A-Z]\d{2}[A-Z]{3,5}\d{4}/;
const EMAIL = /[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i;
const UNKNOWN = '00000000-0000-4000-8000-000000000000';

/**
 * Privacy: account ids, author ids and emails never leave the server (docs/TECH.md → Buy & Sell API,
 * docs/PRODUCT.md → Privacy). Exercises every endpoint, success and error paths, and scans
 * every response body.
 */
describe('privacy', () => {
  it('named posts, replies and Lost & Found show a first name, never an enrollment number (only Buy & Sell does)', async () => {
    const h = await createHarness();
    const post = await h.post('/api/feed/posts', KABIR, { flair: 'event', text: 'Open mic Friday', anonymous: false });
    await h.post(`/api/feed/posts/${post.body.id}/replies`, AARAV, { replyToId: null, text: 'Count me in', anonymous: false });
    const when = h.clock.now().toISOString();
    const item = await h.post('/api/lost/items', MEERA, { kind: 'lost', what: 'Black umbrella', where: 'Gym', when, anonymous: false });
    const dm = (await h.post(`/api/lost/items/${item.body.id}/conversation`, RIYA, {})).body.conversationId as string;
    const seen = [
      (await h.get('/api/feed/posts', RIYA)).body,
      (await h.get(`/api/feed/posts/${post.body.id}/replies`, RIYA)).body,
      (await h.get('/api/lost/items', RIYA)).body,
      (await h.get(`/api/messages/${dm}`, RIYA)).body,
    ];
    h.close();
    const text = JSON.stringify(seen);
    expect(text).not.toMatch(ENROLLMENT);
    for (const name of ['Kabir', 'Aarav', 'Meera']) expect(text).toContain(`"name":"${name}"`);
  });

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

    // Sports: every endpoint, success and error paths.
    const m = await h.post('/api/sports/matches', KABIR, matchInput(h, { playersTotal: 3, playersAlreadyIn: 1 }));
    const matchId = m.body.id as string;
    await h.post('/api/sports/matches', KABIR, matchInput(h, { sport: 'Nope' })); // 400
    await h.get('/api/sports/matches', KABIR);
    await h.get('/api/sports/matches', RIYA);
    const joined = await h.post(`/api/sports/matches/${matchId}/requests`, RIYA);
    const mcid = joined.body.conversationId as string;
    await h.post(`/api/sports/matches/${matchId}/requests`, RIYA); // idempotent
    await h.post(`/api/sports/matches/${matchId}/requests`, KABIR); // 403
    await h.post(`/api/sports/matches/${UNKNOWN}/requests`, RIYA); // 404
    await h.post(`/api/sports/matches/${matchId}/conversation`, MEERA);
    await h.post(`/api/sports/matches/${matchId}/conversation`, KABIR); // 403
    await h.post(`/api/messages/${mcid}/messages`, RIYA, { text: 'Can I join?' });
    const asOrganizer = await h.get(`/api/messages/${mcid}`, KABIR);
    const requestId = asOrganizer.body.subject.request.id as string;
    await h.get(`/api/messages/${mcid}`, RIYA);
    await h.get(`/api/messages/${mcid}/messages`, KABIR);
    await h.post(`/api/sports/requests/${requestId}/accept`, RIYA); // 404
    await h.post(`/api/sports/requests/${requestId}/withdraw`, KABIR); // 404
    await h.post(`/api/sports/requests/${requestId}/decline`, KABIR);
    await h.post(`/api/sports/requests/${requestId}/accept`, KABIR); // 409
    await h.post(`/api/sports/matches/${matchId}/requests`, RIYA); // ask again
    await h.post(`/api/sports/requests/${requestId}/withdraw`, RIYA);
    await h.post(`/api/sports/matches/${matchId}/requests`, RIYA);
    await h.post(`/api/sports/requests/${requestId}/accept`, KABIR);
    await h.get('/api/sports/mine', KABIR);
    await h.get('/api/sports/mine', RIYA);
    await h.get('/api/messages', RIYA);
    await h.get('/api/messages', KABIR);

    // Feed: every endpoint, anonymous and named posts, success and error paths.
    const anonPost = await h.post('/api/feed/posts', KABIR, { flair: 'rant', text: 'Anonymous rant', anonymous: true });
    const postId = anonPost.body.id as string;
    await h.post('/api/feed/posts', AARAV, { flair: 'event', text: 'Open mic Friday', anonymous: false });
    await h.post('/api/feed/posts', KABIR, { flair: 'nope', text: 'x', anonymous: true }); // 400
    await h.post('/api/feed/posts', KABIR, { flair: 'rant', text: 'Photo?', anonymous: true, imageLabel: 'x' }); // 400
    for (const as of [KABIR, AARAV]) {
      await h.get('/api/feed/posts', as);
      await h.get('/api/feed/posts?sort=new&q=rant', as);
      await h.get(`/api/feed/posts/${postId}`, as);
    }
    await h.get('/api/feed/posts?cursor=bad', KABIR); // 400
    await h.get(`/api/feed/posts/${UNKNOWN}`, KABIR); // 404
    await h.put(`/api/feed/posts/${postId}/upvote`, AARAV);
    await h.delete(`/api/feed/posts/${postId}/upvote`, AARAV);
    await h.put(`/api/feed/posts/${postId}/upvote`, MEERA);
    await h.put(`/api/feed/posts/${postId}/save`, AARAV);
    await h.get('/api/feed/saved', AARAV);
    await h.get('/api/feed/mine', KABIR);
    await h.delete(`/api/feed/posts/${postId}/save`, AARAV);

    // Replies: anonymous, the anonymous OP, a named reply, reply to a reply, delete.
    const replies = `/api/feed/posts/${postId}/replies`;
    const r1 = await h.post(replies, AARAV, { replyToId: null, text: 'Anon reply', anonymous: true });
    const r1Id = r1.body.id as string;
    await h.post(replies, KABIR, { replyToId: r1Id, text: 'OP here', anonymous: true });
    await h.post(replies, MEERA, { replyToId: r1Id, text: 'Named reply', anonymous: false });
    await h.post(replies, MEERA, { replyToId: postId, text: 'x', anonymous: true }); // 400
    await h.post(`/api/feed/posts/${UNKNOWN}/replies`, MEERA, { replyToId: null, text: 'x', anonymous: true }); // 404
    for (const as of [KABIR, AARAV, RIYA]) {
      await h.get(`${replies}?sort=top`, as);
      await h.get(`${replies}?sort=newest`, as);
    }
    await h.put(`${replies}/${r1Id}/upvote`, RIYA);
    await h.delete(`${replies}/${r1Id}/upvote`, RIYA);
    await h.delete(`${replies}/${r1Id}`, RIYA); // 403
    await h.delete(`${replies}/${r1Id}`, AARAV);
    await h.put(`${replies}/${r1Id}/upvote`, RIYA); // 404 deleted
    await h.get(replies, RIYA);

    // Polls: create, vote, already voted, bad option, closed.
    const poll = await h.post('/api/feed/posts', AARAV, { flair: 'food', text: 'Best day?', anonymous: true, pollOptions: ['Mon', 'Fri'] });
    const pollId = poll.body.id as string;
    const optionId = poll.body.poll.options[0].id as string;
    await h.get(`/api/feed/posts/${pollId}`, MEERA);
    await h.post(`/api/feed/posts/${pollId}/vote`, MEERA, { optionId });
    await h.post(`/api/feed/posts/${pollId}/vote`, MEERA, { optionId }); // 409
    await h.post(`/api/feed/posts/${pollId}/vote`, KABIR, { optionId: 'nope' }); // 400
    h.clock.advance(2 * 24 * 60 * 60 * 1000);
    await h.get(`/api/feed/posts/${pollId}`, KABIR);
    await h.post(`/api/feed/posts/${pollId}/vote`, KABIR, { optionId }); // 409 closed
    // New posts ↑ and the bell (replies above rang Kabir's and Aarav's; the poll has ended).
    const since = new Date(0).toISOString();
    await h.get(`/api/feed/posts/new-count?since=${since}`, KABIR);
    await h.get(`/api/feed/posts/new-count?since=${since}&flair=rant`, KABIR);
    await h.get('/api/feed/posts/new-count?since=nope', KABIR); // 400
    for (const as of [KABIR, AARAV, MEERA, RIYA]) await h.get('/api/notifications', as);
    await h.post('/api/notifications/read', KABIR);
    await h.get('/api/notifications', KABIR);
    await h.get('/api/notifications'); // 401
    await h.delete(`/api/feed/posts/${postId}`, AARAV); // 403
    await h.delete(`/api/feed/posts/${postId}`, KABIR);
    await h.put(`/api/feed/posts/${postId}/upvote`, AARAV); // 404
    for (let i = 0; i < 5; i++) await h.post('/api/feed/posts', RIYA, { flair: 'meme', text: `meme ${i}`, anonymous: true });
    await h.post('/api/feed/posts', RIYA, { flair: 'meme', text: 'one too many', anonymous: true }); // 429
    h.close();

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

  it('the bell never says who: every kind, no name, enrollment number, label or id of a person', async () => {
    const h = await createHarness();
    const names = DEV_ACCOUNTS.flatMap((a) => [a.fullName, ...a.fullName.split(' ')]);
    const scanned: unknown[] = [];
    const scan = (body: unknown) => {
      scanned.push(body);
      const text = JSON.stringify(body);
      expect(text).not.toMatch(ENROLLMENT);
      expect(text).not.toMatch(EMAIL);
      expect(text).not.toMatch(/Anon|enrollment|accountId|account_id|authorId|author_id|replier/i);
      for (const name of names) expect(text).not.toContain(name);
      for (const id of [...h.accountIds, ...h.authorIds]) expect(text).not.toContain(id);
    };
    // Posts, replies (named and anonymous), upvotes and a poll.
    const named = await h.post('/api/feed/posts', KABIR, { flair: 'event', text: 'Open mic Friday', anonymous: false });
    const anon = await h.post('/api/feed/posts', KABIR, { flair: 'rant', text: 'Wifi again', anonymous: true, pollOptions: ['a', 'b'] });
    for (const id of [named.body.id, anon.body.id] as string[]) {
      const r = await h.post(`/api/feed/posts/${id}/replies`, AARAV, { replyToId: null, text: 'Named reply', anonymous: false });
      await h.post(`/api/feed/posts/${id}/replies`, MEERA, { replyToId: r.body.id, text: 'Anon reply', anonymous: true });
      await h.post(`/api/feed/posts/${id}/replies`, KABIR, { replyToId: r.body.id, text: 'OP reply', anonymous: true });
      await h.put(`/api/feed/posts/${id}/upvote`, MEERA);
      await h.put(`/api/feed/posts/${id}/replies/${r.body.id}/upvote`, RIYA);
    }
    // A listing DM, a ride (asked, accepted, auto-declined, declined), a game (asked, accepted, declined), Lost & Found.
    const listing = await h.post('/api/market/listings', AARAV, listingInput());
    const lcid = (await h.post(`/api/market/listings/${listing.body.id}/conversation`, KABIR)).body.conversationId as string;
    await h.post(`/api/messages/${lcid}/messages`, KABIR, { text: 'Hi Aarav, is it available?' });
    await h.post(`/api/messages/${lcid}/messages`, AARAV, { text: 'Yes Kabir' });
    const ride = await h.post('/api/rides', KABIR, rideInput(h, { seatsTotal: 2 }));
    const rideDms = [];
    for (const as of [RIYA, MEERA]) rideDms.push((await h.post(`/api/rides/${ride.body.id}/requests`, as)).body.conversationId as string);
    const seat = (await h.get(`/api/messages/${rideDms[0]}`, KABIR)).body.subject.request.id as string;
    await h.post(`/api/rides/requests/${seat}/accept`, KABIR);
    const ride3 = await h.post('/api/rides', AARAV, rideInput(h));
    const r3cid = (await h.post(`/api/rides/${ride3.body.id}/requests`, RIYA)).body.conversationId as string;
    const r3seat = (await h.get(`/api/messages/${r3cid}`, AARAV)).body.subject.request.id as string;
    await h.post(`/api/rides/requests/${r3seat}/accept`, AARAV);
    expect((await h.post(`/api/rides/requests/${r3seat}/remove`, AARAV)).status).toBe(204); // ride_removed
    const ride2 = await h.post('/api/rides', MEERA, rideInput(h));
    const r2cid = (await h.post(`/api/rides/${ride2.body.id}/requests`, AARAV)).body.conversationId as string;
    await h.post(`/api/rides/requests/${(await h.get(`/api/messages/${r2cid}`, MEERA)).body.subject.request.id}/decline`, MEERA);
    const match = await h.post('/api/sports/matches', KABIR, matchInput(h));
    const matchDms = [];
    for (const as of [RIYA, MEERA]) matchDms.push((await h.post(`/api/sports/matches/${match.body.id}/requests`, as)).body.conversationId as string);
    const spot = async (cid: string) => (await h.get(`/api/messages/${cid}`, KABIR)).body.subject.request.id as string;
    await h.post(`/api/sports/requests/${await spot(matchDms[0]!)}/accept`, KABIR);
    await h.post(`/api/sports/requests/${await spot(matchDms[1]!)}/decline`, KABIR);
    const match2 = await h.post('/api/sports/matches', AARAV, matchInput(h));
    const m2cid = (await h.post(`/api/sports/matches/${match2.body.id}/requests`, RIYA)).body.conversationId as string;
    const m2spot = (await h.get(`/api/messages/${m2cid}`, AARAV)).body.subject.request.id as string;
    await h.post(`/api/sports/requests/${m2spot}/accept`, AARAV);
    expect((await h.post(`/api/sports/requests/${m2spot}/remove`, AARAV)).status).toBe(204); // match_removed
    // Group chats: a message naming someone, then both hosts leave (their riders / players take over).
    // The host writes it, so Riya (who stays) keeps the bell item: leaving takes your own away.
    await h.post(`/api/rides/${ride.body.id}/chat/messages`, KABIR, { text: 'Group hello from Kabir Malhotra to Riya Kapoor' });
    expect((await h.post(`/api/rides/${ride.body.id}/leave`, KABIR)).status).toBe(204); // ride_new_host
    expect((await h.post(`/api/sports/matches/${match.body.id}/leave`, KABIR)).status).toBe(204); // match_new_host
    const when = h.clock.now().toISOString();
    const found = await h.post('/api/lost/items', KABIR, { kind: 'found', what: 'Blue bottle', where: 'Library', when, checkQuestion: 'Colour of the lid?', anonymous: false });
    await h.post(`/api/lost/items/${found.body.id}/conversation`, RIYA, { answer: 'Red, ask Riya Kapoor' });
    const lost = await h.post('/api/lost/items', AARAV, { kind: 'lost', what: 'Black umbrella', where: 'Gym', when, anonymous: true });
    await h.post(`/api/lost/items/${lost.body.id}/conversation`, MEERA, {});
    h.clock.advance(2 * 24 * 60 * 60 * 1000);
    const bells = new Map<string, string>();
    for (const as of [KABIR, AARAV, MEERA, RIYA]) {
      const body = (await h.get('/api/notifications', as)).body as unknown;
      scan(body);
      bells.set(as, JSON.stringify(body));
    }
    h.close();
    const all = JSON.stringify(scanned);
    for (const kind of NOTIFICATION_KINDS) expect(all).toContain(`"kind":"${kind}"`); // sanity: every kind rang
    // Never what someone else wrote (replies, DMs, a check answer); my own upvoted reply only in my bell.
    expect(all).not.toMatch(/Anon reply|OP reply|is it available|Yes Kabir|Red, ask|Group hello/);
    for (const [as, bell] of bells) expect(bell.includes('Named reply')).toBe(as === AARAV);
  });

  it('sports responses never carry an enrollment number or an email (display name only)', async () => {
    const h = await createHarness();
    const scanned: unknown[] = [];
    const scan = (body: unknown) => {
      scanned.push(body);
      const text = JSON.stringify(body);
      expect(text).not.toMatch(ENROLLMENT);
      expect(text).not.toMatch(EMAIL);
      expect(text).not.toMatch(/enrollment/i);
    };

    const m = await h.post('/api/sports/matches', KABIR, matchInput(h, { playersTotal: 3, playersAlreadyIn: 1 }));
    scan(m.body);
    const matchId = m.body.id as string;
    const joined = await h.post(`/api/sports/matches/${matchId}/requests`, RIYA);
    scan(joined.body);
    scan((await h.post(`/api/sports/matches/${matchId}/conversation`, AARAV)).body);
    const cid = joined.body.conversationId as string;
    await h.post(`/api/messages/${cid}/messages`, RIYA, { text: 'Can I join?' });
    const asOrganizer = await h.get(`/api/messages/${cid}`, KABIR);
    scan(asOrganizer.body);
    scan((await h.get(`/api/messages/${cid}`, RIYA)).body);
    scan((await h.get(`/api/messages/${cid}/messages`, KABIR)).body);
    await h.post(`/api/sports/requests/${asOrganizer.body.subject.request.id}/accept`, KABIR);
    for (const as of [KABIR, RIYA, AARAV]) {
      scan((await h.get('/api/sports/matches', as)).body);
      scan((await h.get('/api/sports/mine', as)).body);
      const inbox = (await h.get('/api/messages', as)).body as Array<{ subject: { kind: string } }>;
      scan(inbox.filter((c) => c.subject.kind === 'match'));
    }
    expect(scanned.length).toBeGreaterThan(10);
    expect(JSON.stringify(scanned)).toContain('Kabir'); // sanity: the display name is shown
  });

  it('rides responses never carry an enrollment number, an email or an id of a person (first name only)', async () => {
    const h = await createHarness();
    const scanned: unknown[] = [];
    const scan = (body: unknown) => {
      scanned.push(body);
      const text = JSON.stringify(body);
      expect(text).not.toMatch(ENROLLMENT);
      expect(text).not.toMatch(EMAIL);
      expect(text).not.toMatch(/enrollment|accountId|account_id|authorId|author_id/i);
      for (const id of [...h.accountIds, ...h.authorIds]) expect(text).not.toContain(id);
    };

    const r = await h.post('/api/rides', KABIR, rideInput(h, { seatsTotal: 2 }));
    scan(r.body);
    const rideId = r.body.id as string;
    scan((await h.post('/api/rides', KABIR, rideInput(h, { seatsTotal: 0 }))).body); // 400
    const asked = await h.post(`/api/rides/${rideId}/requests`, RIYA);
    scan(asked.body);
    const waiting = await h.post(`/api/rides/${rideId}/requests`, MEERA);
    scan((await h.post(`/api/rides/${rideId}/requests`, KABIR)).body); // 403
    scan((await h.post(`/api/rides/${UNKNOWN}/requests`, RIYA)).body); // 404
    const cid = asked.body.conversationId as string;
    await h.post(`/api/messages/${cid}/messages`, RIYA, { text: 'Can I take a seat?' });
    const asOwner = await h.get(`/api/messages/${cid}`, KABIR);
    scan(asOwner.body);
    scan((await h.get(`/api/messages/${cid}/messages`, KABIR)).body);
    scan((await h.post(`/api/rides/requests/${asOwner.body.subject.request.id}/accept`, RIYA)).body); // 404
    await h.post(`/api/rides/requests/${asOwner.body.subject.request.id}/accept`, KABIR);
    scan((await h.post(`/api/rides/${rideId}/requests`, AARAV)).body); // 409 full
    scan((await h.post(`/api/messages/${waiting.body.conversationId}/messages`, MEERA, { text: 'Hi' })).body); // 409
    // The group chat: members see first names only; the host sees request ids, never author ids.
    scan((await h.post(`/api/rides/${rideId}/chat/messages`, RIYA, { text: 'On my way' })).body);
    for (const as of [KABIR, RIYA]) {
      scan((await h.get(`/api/rides/${rideId}/chat`, as)).body);
      scan((await h.get(`/api/rides/${rideId}/chat/messages`, as)).body);
      scan((await h.get('/api/rides/chats', as)).body);
    }
    scan((await h.get(`/api/rides/${rideId}/chat`, MEERA)).body); // 404
    // Leave: refusals first, then Riya gives her seat back (full → open).
    scan((await h.post(`/api/rides/${UNKNOWN}/leave`, RIYA)).body); // 404
    scan((await h.post(`/api/rides/${rideId}/leave`, MEERA)).body); // 409 not accepted
    const left = await h.post(`/api/rides/${rideId}/leave`, RIYA);
    expect(left.status).toBe(204);
    scan(left.text);
    scan((await h.get(`/api/messages/${cid}`, RIYA)).body);
    // Aarav joins, Kabir (the host) leaves: Aarav is the host now.
    const aaravCid = (await h.post(`/api/rides/${rideId}/requests`, AARAV)).body.conversationId as string;
    const aaravSeat = (await h.get(`/api/messages/${aaravCid}`, KABIR)).body.subject.request.id as string;
    expect((await h.post(`/api/rides/requests/${aaravSeat}/accept`, KABIR)).status).toBe(204);
    expect((await h.post(`/api/rides/${rideId}/leave`, KABIR)).status).toBe(204);
    for (const as of [KABIR, RIYA, MEERA, AARAV]) {
      scan((await h.get('/api/rides', as)).body);
      scan((await h.get('/api/rides/mine', as)).body);
      scan((await h.get(`/api/rides/${rideId}`, as)).body);
      scan((await h.get('/api/messages', as)).body);
      scan((await h.get('/api/rides/chats', as)).body);
      scan((await h.get(`/api/rides/${rideId}/chat/messages`, as)).body);
    }
    expect(scanned.length).toBeGreaterThan(20);
    expect(JSON.stringify(scanned)).toContain('Riya'); // sanity: first names are shown
  });
});
