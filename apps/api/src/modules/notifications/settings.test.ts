import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_KINDS,
  notificationSettings,
  type NotificationKind,
} from '@circle/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AARAV, createHarness, KABIR, matchInput, MEERA, rideInput, RIYA, type Harness } from '../../testing/harness';
import type { Viewer } from '../auth';
import { NOTIFICATION_TTL_MS, SWEEP_EVERY_MS } from './service';
import { GROUP_OF, settingsFrom } from './settings';
import type { NewNotification } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
const SETTINGS = '/api/me/notification-settings';

let h: Harness;
let kabir: Viewer, aarav: Viewer, meera: Viewer, riya: Viewer;
beforeEach(async () => {
  h = await createHarness();
  [kabir, aarav, meera, riya] = [KABIR, AARAV, MEERA, RIYA].map((e) => h.seeded.find((r) => r.enrollment === e)!) as [
    Viewer,
    Viewer,
    Viewer,
    Viewer,
  ];
});
afterEach(() => h.close());

const kindsOf = async (as: string) => ((await h.get('/api/notifications', as)).body as Array<{ kind: NotificationKind }>).map((n) => n.kind);

describe('settings', () => {
  it('every kind has one switch', () => {
    for (const kind of NOTIFICATION_KINDS) expect(DEFAULT_NOTIFICATION_SETTINGS).toHaveProperty(GROUP_OF[kind]);
  });

  it('stored values overlay the defaults; anything invalid is ignored', () => {
    expect(settingsFrom(null)).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
    expect(settingsFrom({ upvotes: false })).toEqual({ ...DEFAULT_NOTIFICATION_SETTINGS, upvotes: false });
    expect(settingsFrom({ upvotes: 'no' })).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  });

  it('GET is all on by default; PUT changes only the given switches and returns all of them', async () => {
    const got = await h.get(SETTINGS, KABIR);
    expect(got.status).toBe(200);
    expect(got.body).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
    const put = await h.put(SETTINGS, KABIR, { upvotes: false, plans: false });
    expect(put.status).toBe(200);
    expect(notificationSettings.parse(put.body)).toEqual({ ...DEFAULT_NOTIFICATION_SETTINGS, upvotes: false, plans: false });
    expect((await h.put(SETTINGS, KABIR, { plans: true })).body).toEqual({ ...DEFAULT_NOTIFICATION_SETTINGS, upvotes: false });
    expect((await h.put(SETTINGS, KABIR, {})).body).toEqual({ ...DEFAULT_NOTIFICATION_SETTINGS, upvotes: false });
    expect((await h.get(SETTINGS, KABIR)).body).toEqual({ ...DEFAULT_NOTIFICATION_SETTINGS, upvotes: false });
    expect((await h.get(SETTINGS, AARAV)).body).toEqual(DEFAULT_NOTIFICATION_SETTINGS); // only mine
  });

  it('validates the body, needs sign-in, and limits changes per account', async () => {
    expect((await h.put(SETTINGS, KABIR, { upvotes: 'no' })).status).toBe(400);
    expect((await h.put(SETTINGS, KABIR, [])).status).toBe(400);
    expect((await h.get(SETTINGS)).status).toBe(401);
    expect((await h.put(SETTINGS, undefined, { upvotes: false })).status).toBe(401);
    for (let i = 0; i < 60; i++) expect((await h.put(SETTINGS, AARAV, { polls: i % 2 === 0 })).status).toBe(200);
    expect((await h.put(SETTINGS, AARAV, { polls: true })).status).toBe(429);
    expect((await h.put(SETTINGS, KABIR, { polls: true })).status).toBe(200); // per account
  });

  it('a switched-off group creates nothing; other groups and other people still ring', async () => {
    await h.put(SETTINGS, KABIR, { upvotes: false, messages: false, plans: false, polls: false, lostFound: false });
    const post = await h.services.feed.create(kabir, { flair: 'food', text: 'Best mess day?', anonymous: true, pollOptions: ['Mon', 'Sun'] });
    await h.put(`/api/feed/posts/${post.id}/upvote`, AARAV);
    await h.services.threads.create(aarav, post.id, { replyToId: null, text: 'Sunday', anonymous: true }); // replies: on
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string };
    const cid = (await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId as string;
    await h.post(`/api/messages/${cid}/messages`, RIYA, { text: 'Hi' });
    await h.post(`/api/messages/${cid}/messages`, KABIR, { text: 'Hello' }); // Riya's switches are all on
    const match = (await h.post('/api/sports/matches', KABIR, matchInput(h))).body as { id: string };
    await h.post(`/api/sports/matches/${match.id}/requests`, MEERA);
    const found = (
      await h.post('/api/lost/items', KABIR, { kind: 'lost', what: 'Keys', where: 'Gym', when: h.clock.now().toISOString(), anonymous: true })
    ).body as { id: string };
    await h.post(`/api/lost/items/${found.id}/conversation`, MEERA, {});
    h.clock.advance(2 * DAY_MS); // the poll has ended
    expect(await kindsOf(KABIR)).toEqual(['reply_to_post']);
    expect(await kindsOf(RIYA)).toEqual(['dm_message']);

    // Switched back on, new ones ring again.
    await h.put(SETTINGS, KABIR, { upvotes: true, polls: true });
    await h.put(`/api/feed/posts/${post.id}/upvote`, MEERA);
    expect((await kindsOf(KABIR)).sort()).toEqual(['poll_ended', 'post_upvoted', 'reply_to_post']);
  });
});

describe('7-day expiry', () => {
  const at = (msAgo: number) => new Date(h.clock.now().getTime() - msAgo);
  const row = (recipient: Viewer, createdAt: Date, postId: string): NewNotification => ({
    recipientAuthorId: recipient.authorId,
    kind: 'post_upvoted',
    postId,
    replyId: null,
    conversationId: null, rideId: null, matchId: null,
    title: null,
    body: null,
    createdAt,
  });
  const stored = (v: Viewer) => h.repos.notifications.listFor(v.authorId, new Date(0), 1000);

  it('listing deletes my expired items (only mine) and shows only newer ones', async () => {
    const postId = (await h.services.feed.create(kabir, { flair: 'food', text: 'Mess menu', anonymous: true })).id;
    await h.repos.notifications.insert(row(kabir, at(NOTIFICATION_TTL_MS), postId)); // exactly 7 days: expired
    await h.repos.notifications.insert(row(kabir, at(NOTIFICATION_TTL_MS - 1), postId));
    await h.repos.notifications.insert(row(aarav, at(NOTIFICATION_TTL_MS + DAY_MS), postId));
    const list = await h.services.notifications.list(kabir);
    expect(list.map((n) => n.createdAt)).toEqual([at(NOTIFICATION_TTL_MS - 1).toISOString()]);
    expect(await stored(kabir)).toHaveLength(1);
    expect(await stored(aarav)).toHaveLength(1); // someone else's: left for the sweep
    h.clock.advance(1);
    expect(await h.services.notifications.list(kabir)).toEqual([]);
    expect(await stored(kabir)).toEqual([]);
  });

  it('creating one sweeps everyone’s expired items, at most once an hour per server', async () => {
    const postId = (await h.services.feed.create(kabir, { flair: 'food', text: 'Mess menu', anonymous: true })).id;
    const sweep = vi.spyOn(h.repos.notifications, 'deleteExpired');
    await h.repos.notifications.insert(row(aarav, at(NOTIFICATION_TTL_MS + 1), postId));
    await h.repos.notifications.insert(row(meera, at(NOTIFICATION_TTL_MS + 1), postId));
    await h.services.feed.setUpvote(aarav, postId, true); // rings Kabir, sweeps
    expect(await stored(aarav)).toEqual([]);
    expect(await stored(meera)).toEqual([]);
    expect(await stored(kabir)).toHaveLength(1);

    await h.repos.notifications.insert(row(meera, at(NOTIFICATION_TTL_MS + 1), postId));
    h.clock.advance(SWEEP_EVERY_MS - 1);
    await h.services.feed.setUpvote(meera, postId, true); // within the hour: no sweep
    expect(await stored(meera)).toHaveLength(1);
    h.clock.advance(1);
    await h.services.feed.setUpvote(riya, postId, true);
    expect(await stored(meera)).toEqual([]);
    expect(sweep).toHaveBeenCalledTimes(2);
  });

  it('a poll that ended more than 7 days ago never rings', async () => {
    await h.services.feed.create(kabir, { flair: 'food', text: 'Best mess day?', anonymous: true, pollOptions: ['Mon', 'Sun'] });
    h.clock.advance(DAY_MS + NOTIFICATION_TTL_MS);
    expect(await h.services.notifications.list(kabir)).toEqual([]);
    expect(await stored(kabir)).toEqual([]);
  });
});
