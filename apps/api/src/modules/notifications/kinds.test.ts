import { notification, type Notification } from '@circle/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../log';
import { AARAV, createHarness, KABIR, listingInput, matchInput, MEERA, rideInput, RIYA, type Harness } from '../../testing/harness';
import type { Viewer } from '../auth';
import { createPostLookup } from '../feed';
import { createReplyLookup } from '../threads';
import { createMemoryNotificationsRepository } from './memoryRepository';
import { createNotificationsService } from './service';
import { campusWhen } from './text';

/** The bell's new kinds (upvotes, DMs, rides, sports, Lost & Found), end to end on the in-memory app. */
let h: Harness;
let kabir: Viewer, aarav: Viewer, meera: Viewer;
beforeEach(async () => {
  h = await createHarness();
  [kabir, aarav, meera] = [KABIR, AARAV, MEERA].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [Viewer, Viewer, Viewer];
});
afterEach(() => h.close());

const bell = async (as: string): Promise<Notification[]> => {
  const res = await h.get('/api/notifications', as);
  expect(res.status).toBe(200);
  return notification.array().parse(res.body);
};
const kindsOf = async (as: string) => (await bell(as)).map((n) => n.kind);
const item = (fields: Partial<Notification>) => ({ id: expect.any(String), createdAt: expect.any(String), read: false, ...fields });

describe('upvotes', () => {
  it('every upvote turned on rings the post author; a repeat, my own, and the voter get nothing', async () => {
    const post = await h.services.feed.create(kabir, { flair: 'question', text: 'Is the library open on Sunday?', anonymous: true });
    const upvote = (as: string) => h.put(`/api/feed/posts/${post.id}/upvote`, as);
    await upvote(AARAV);
    await upvote(AARAV); // already on: nothing
    await upvote(KABIR); // my own post: nothing
    expect(await bell(KABIR)).toEqual([
      item({ kind: 'post_upvoted', title: 'Your post got an upvote', body: 'Is the library open on Sunday?', href: `/post/${post.id}` }),
    ]);
    expect(await bell(AARAV)).toEqual([]);
    await h.delete(`/api/feed/posts/${post.id}/upvote`, AARAV);
    expect(await kindsOf(KABIR)).toEqual(['post_upvoted']); // turning it off rings nothing
    await upvote(AARAV); // turned on again
    await upvote(MEERA);
    expect(await kindsOf(KABIR)).toEqual(['post_upvoted', 'post_upvoted', 'post_upvoted']);
  });

  it('a reply upvote rings the reply author with the start of their reply; deleted replies drop out', async () => {
    const post = await h.services.feed.create(kabir, { flair: 'question', text: 'Is the library open on Sunday?', anonymous: true });
    const reply = await h.services.threads.create(aarav, post.id, { replyToId: null, text: 'Yes, till 2 am', anonymous: true });
    const upvote = (as: string) => h.put(`/api/feed/posts/${post.id}/replies/${reply.id}/upvote`, as);
    await upvote(MEERA);
    await upvote(MEERA); // already on
    await upvote(AARAV); // my own reply
    expect(await bell(AARAV)).toEqual([
      item({ kind: 'reply_upvoted', title: 'Your reply got an upvote', body: 'Yes, till 2 am', href: `/post/${post.id}` }),
    ]);
    expect(await bell(MEERA)).toEqual([]);
    expect(await kindsOf(KABIR)).toEqual(['reply_to_post']); // the reply, not the upvote on it
    await h.services.threads.remove(aarav, post.id, reply.id);
    expect(await bell(AARAV)).toEqual([]);
  });
});

describe('DM messages', () => {
  it('each message rings the other participant, naming the listing, never the sender', async () => {
    const listing = (await h.post('/api/market/listings', AARAV, listingInput())).body as { id: string };
    const cid = (await h.post(`/api/market/listings/${listing.id}/conversation`, KABIR)).body.conversationId as string;
    await h.post(`/api/messages/${cid}/messages`, KABIR, { text: 'Hi, is it available?' });
    await h.post(`/api/messages/${cid}/messages`, KABIR, { text: 'Can pay cash' });
    expect(await bell(AARAV)).toEqual([
      item({ kind: 'dm_message', title: 'New message', body: 'Casio fx-991EX calculator', href: `/messages/${cid}` }),
      item({ kind: 'dm_message', title: 'New message', body: 'Casio fx-991EX calculator', href: `/messages/${cid}` }),
    ]);
    expect(await bell(KABIR)).toEqual([]);
    await h.post(`/api/messages/${cid}/messages`, AARAV, { text: 'Yes!' });
    expect(await kindsOf(KABIR)).toEqual(['dm_message']);
    expect(await kindsOf(AARAV)).toHaveLength(2);
  });

  it('names a ride, a game or a Lost & Found item the same way', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string; departAt: string };
    const rideDm = (await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId as string;
    await h.post(`/api/messages/${rideDm}/messages`, KABIR, { text: 'Sure' });
    const match = (await h.post('/api/sports/matches', KABIR, matchInput(h))).body as { id: string; startsAt: string };
    const matchDm = (await h.post(`/api/sports/matches/${match.id}/conversation`, RIYA)).body.conversationId as string;
    await h.post(`/api/messages/${matchDm}/messages`, KABIR, { text: 'Come along' });
    const riya = (await bell(RIYA)).map((n) => [n.kind, n.body, n.href]);
    expect(riya).toEqual([
      ['dm_message', `Badminton · ${campusWhen(new Date(match.startsAt))}`, `/messages/${matchDm}`],
      ['dm_message', `IGI Airport, T3 · ${campusWhen(new Date(ride.departAt))}`, `/messages/${rideDm}`],
    ]);
  });
});

describe('rides', () => {
  /** The owner's view of the rider's seat request, from their DM. */
  const requestIdOf = async (cid: string) => (await h.get(`/api/messages/${cid}`, KABIR)).body.subject.request.id as string;

  it('asking rings the owner; accepting rings the rider; filling up rings everyone auto-declined', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h, { seatsTotal: 2 }))).body as { id: string; departAt: string };
    const body = `IGI Airport, T3 · ${campusWhen(new Date(ride.departAt))}`;
    const riyaDm = (await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId as string;
    await h.post(`/api/rides/${ride.id}/requests`, RIYA); // asking again while requested: nothing new
    const meeraDm = (await h.post(`/api/rides/${ride.id}/requests`, MEERA)).body.conversationId as string;
    expect(await bell(KABIR)).toEqual([
      item({ kind: 'ride_request', title: 'Someone asked for a seat', body, href: `/messages/${meeraDm}` }),
      item({ kind: 'ride_request', title: 'Someone asked for a seat', body, href: `/messages/${riyaDm}` }),
    ]);
    expect(await bell(RIYA)).toEqual([]);

    expect((await h.post(`/api/rides/requests/${await requestIdOf(riyaDm)}/accept`, KABIR)).status).toBe(204);
    expect(await bell(RIYA)).toEqual([item({ kind: 'ride_accepted', title: 'Your seat is confirmed', body, href: `/messages/${riyaDm}` })]);
    expect(await bell(MEERA)).toEqual([
      item({ kind: 'ride_declined', title: 'Your seat request was declined', body, href: `/messages/${meeraDm}` }),
    ]);
    expect(await kindsOf(KABIR)).toEqual(['ride_request', 'ride_request']); // my own decisions ring nothing for me
  });

  it('declining rings the rider; asking again after a decline rings the owner again', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string };
    const cid = (await h.post(`/api/rides/${ride.id}/requests`, AARAV)).body.conversationId as string;
    expect((await h.post(`/api/rides/requests/${await requestIdOf(cid)}/decline`, KABIR)).status).toBe(204);
    expect((await bell(AARAV)).map((n) => [n.kind, n.title, n.href])).toEqual([
      ['ride_declined', 'Your seat request was declined', `/messages/${cid}`],
    ]);
    await h.post(`/api/rides/${ride.id}/requests`, AARAV);
    expect(await kindsOf(KABIR)).toEqual(['ride_request', 'ride_request']);
  });
});

describe('rides: removal and the host leaving', () => {
  const requestIdOf = async (owner: string, cid: string) =>
    (await h.get(`/api/messages/${cid}`, owner)).body.subject.request.id as string;

  it('removing rings the rider (their DM with the host); the host hears nothing', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string; departAt: string };
    const body = `IGI Airport, T3 · ${campusWhen(new Date(ride.departAt))}`;
    const cid = (await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId as string;
    const requestId = await requestIdOf(KABIR, cid);
    await h.post(`/api/rides/requests/${requestId}/accept`, KABIR);
    expect((await h.post(`/api/rides/requests/${requestId}/remove`, KABIR)).status).toBe(204);
    expect((await bell(RIYA))[0]).toEqual(
      item({ kind: 'ride_removed', title: 'You were removed from a ride', body, href: `/messages/${cid}` }),
    );
    expect(await kindsOf(KABIR)).toEqual(['ride_request']);
  });

  it('the host leaving rings every waiting rider (their DM with the host who left), not the new host', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string; departAt: string };
    const body = `IGI Airport, T3 · ${campusWhen(new Date(ride.departAt))}`;
    const riyaDm = (await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId as string;
    await h.post(`/api/rides/requests/${await requestIdOf(KABIR, riyaDm)}/accept`, KABIR);
    const meeraDm = (await h.post(`/api/rides/${ride.id}/requests`, MEERA)).body.conversationId as string;
    expect((await h.post(`/api/rides/${ride.id}/leave`, KABIR)).status).toBe(204);
    expect((await bell(MEERA))[0]).toEqual(
      item({ kind: 'ride_declined', title: 'Your seat request was declined', body, href: `/messages/${meeraDm}` }),
    );
    expect(await kindsOf(RIYA)).toEqual(['ride_accepted']);
    expect(await kindsOf(KABIR)).toEqual(['ride_request', 'ride_request']);
  });
});

describe('sports', () => {
  const requestIdOf = async (cid: string) => (await h.get(`/api/messages/${cid}`, KABIR)).body.subject.request.id as string;

  it("I'm in rings the organizer; accepting and declining ring the player", async () => {
    const match = (await h.post('/api/sports/matches', KABIR, matchInput(h))).body as { id: string; startsAt: string };
    const body = `Badminton · ${campusWhen(new Date(match.startsAt))}`;
    const riyaDm = (await h.post(`/api/sports/matches/${match.id}/requests`, RIYA)).body.conversationId as string;
    await h.post(`/api/sports/matches/${match.id}/requests`, RIYA); // idempotent: nothing new
    const meeraDm = (await h.post(`/api/sports/matches/${match.id}/requests`, MEERA)).body.conversationId as string;
    expect(await bell(KABIR)).toEqual([
      item({ kind: 'match_request', title: 'Someone wants to join your game', body, href: `/messages/${meeraDm}` }),
      item({ kind: 'match_request', title: 'Someone wants to join your game', body, href: `/messages/${riyaDm}` }),
    ]);
    await h.post(`/api/sports/requests/${await requestIdOf(riyaDm)}/accept`, KABIR);
    await h.post(`/api/sports/requests/${await requestIdOf(meeraDm)}/decline`, KABIR);
    expect(await bell(RIYA)).toEqual([
      item({ kind: 'match_accepted', title: 'Your spot in the game is confirmed', body, href: `/messages/${riyaDm}` }),
    ]);
    expect(await bell(MEERA)).toEqual([
      item({ kind: 'match_declined', title: 'Your request to join was declined', body, href: `/messages/${meeraDm}` }),
    ]);
    expect(await kindsOf(KABIR)).toEqual(['match_request', 'match_request']);
  });
});

describe('Lost & Found', () => {
  const post = (as: string, kind: 'lost' | 'found', what: string) =>
    h.post('/api/lost/items', as, {
      kind,
      what,
      where: 'Library, 2nd floor',
      when: h.clock.now().toISOString(),
      ...(kind === 'found' ? { checkQuestion: 'What sticker is on it?' } : {}),
      anonymous: true,
    });

  it('"This is mine" and "I found it" ring the poster once per new DM, naming the item', async () => {
    const found = (await post(KABIR, 'found', 'Blue water bottle')).body as { id: string };
    const lost = (await post(AARAV, 'lost', 'Black umbrella')).body as { id: string };
    const mine = (await h.post(`/api/lost/items/${found.id}/conversation`, RIYA, { answer: 'A cat' })).body.conversationId as string;
    await h.post(`/api/lost/items/${found.id}/conversation`, RIYA, { answer: 'A cat' }); // existing DM: nothing new
    const foundIt = (await h.post(`/api/lost/items/${lost.id}/conversation`, MEERA, {})).body.conversationId as string;
    // The check answer is the DM's first message, but the claim is the one item for it.
    expect(await bell(KABIR)).toEqual([
      item({ kind: 'lost_claim', title: 'Someone says this is theirs', body: 'Blue water bottle', href: `/messages/${mine}` }),
    ]);
    expect(await bell(AARAV)).toEqual([
      item({ kind: 'lost_claim', title: 'Someone found your item', body: 'Black umbrella', href: `/messages/${foundIt}` }),
    ]);
    expect(await bell(RIYA)).toEqual([]);
  });
});

describe('sending never fails the action', () => {
  it('a failing lookup or insert is logged by kind only, with no ids', async () => {
    const lines: string[] = [];
    const log = createLogger('info', { write: (l: string) => void lines.push(l) });
    const repo = createMemoryNotificationsRepository();
    const notifications = createNotificationsService({
      repo,
      posts: createPostLookup(h.repos.feed),
      replies: createReplyLookup(h.repos.threads),
      polls: h.services.polls,
      log,
      now: h.clock.now,
    });
    await expect(
      notifications.conversationEvent({
        kind: 'dm_message',
        recipientAuthorId: kabir.authorId,
        actorAuthorId: aarav.authorId,
        about: () => Promise.reject(new Error(`no subject for ${kabir.authorId}`)),
      }),
    ).resolves.toBeUndefined();
    repo.insert = vi.fn().mockRejectedValue(new Error(`insert failed for ${meera.authorId}`));
    await expect(
      notifications.upvoted({ target: 'post', postId: kabir.authorId, authorId: meera.authorId, voterAuthorId: aarav.authorId }),
    ).resolves.toBeUndefined();
    expect(lines.map((l) => JSON.parse(l) as { msg: string; kind: string })).toEqual([
      expect.objectContaining({ msg: 'Notification not sent', kind: 'dm_message', error: 'Error' }),
      expect.objectContaining({ msg: 'Notification not sent', kind: 'post_upvoted', error: 'Error' }),
    ]);
    for (const id of [kabir.authorId, aarav.authorId, meera.authorId]) expect(lines.join('\n')).not.toContain(id);
  });

  it('nothing is looked up for my own action', async () => {
    const about = vi.fn();
    await h.services.notifications.conversationEvent({
      kind: 'lost_claim',
      recipientAuthorId: kabir.authorId,
      actorAuthorId: kabir.authorId,
      about,
    });
    expect(about).not.toHaveBeenCalled();
    expect(await bell(KABIR)).toEqual([]);
  });
});
