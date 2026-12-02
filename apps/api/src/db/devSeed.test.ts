import { describe, expect, it } from 'vitest';
import { systemClock } from '../clock';
import { createMemoryRepositories, createModuleServices } from '../container';
import { createMemoryObjectStore } from '../modules/media';
import { createLogger } from '../log';
import { DEV_ACCOUNTS } from '../modules/accounts';
import { seedDev, DEV_LISTINGS, DEV_LOST_ITEMS, DEV_MATCHES, DEV_POSTS, DEV_RIDES, istTime } from './devSeed';

describe('dev seed', () => {
  it('is idempotent', async () => {
    const repos = createMemoryRepositories();
    const services = createModuleServices(repos, { now: systemClock, log: createLogger('silent'), onRevoked: async () => {}, objects: createMemoryObjectStore(systemClock) });
    expect(await seedDev(repos, services)).toEqual({
      accounts: 6,
      listings: DEV_LISTINGS.length,
      matches: DEV_MATCHES.length,
      rides: DEV_RIDES.length,
      lostItems: DEV_LOST_ITEMS.length,
      posts: DEV_POSTS.length,
    });
    expect(await seedDev(repos, services)).toEqual({ accounts: 6, listings: 0, matches: 0, rides: 0, lostItems: 0, posts: 0 });
    expect(await repos.accounts.listActive()).toHaveLength(6);

    const kabir = await services.accounts.findByEnrollment('E23BBAU0107');
    if (!kabir) throw new Error('missing');
    const visible = await services.market.list(kabir);
    expect(visible).toHaveLength(DEV_LISTINGS.length);
    expect(visible.filter((l) => l.status === 'sold')).toHaveLength(1);

    const matches = await services.sports.list(kabir);
    expect(matches).toHaveLength(DEV_MATCHES.length);
    expect(matches[matches.length - 1]).toMatchObject({ sport: 'Table tennis', status: 'full', playersIn: 2 });
    expect(matches.find((m) => m.sport === 'Cricket')).toMatchObject({ isMine: true, playersIn: 5, playersTotal: 8 });
    expect(matches.find((m) => m.sport === 'Badminton')).toMatchObject({ organizer: { name: 'Aarav' }, playersIn: 3, playersTotal: 4 });

    const riya = await services.accounts.findByEnrollment('E24BBAU0332');
    if (!riya) throw new Error('missing');
    const riyasDms = await services.chat.list(riya);
    expect(riyasDms.find((c) => c.subject.kind === 'match')).toMatchObject({
      role: 'player',
      other: { name: 'Kabir' },
      subject: { kind: 'match', sport: 'Cricket', request: { status: 'requested' } },
      lastMessage: { text: 'Can I join? I bowl medium pace.', mine: true },
    });
    expect(riyasDms.find((c) => c.subject.kind === 'ride')).toMatchObject({
      role: 'rider',
      other: { name: 'Kabir' },
      subject: { kind: 'ride', destination: 'DLF Mall of India', status: 'open', request: { status: 'requested' } },
      lastMessage: { text: "Hi! Can I take a seat? I'll split the fare.", mine: true },
      canReply: true,
    });

    const rides = await services.rides.list(kabir);
    expect(rides.map((r) => [r.destination, r.status, r.members.map((m) => m.name)])).toEqual([
      ['Knowledge Park II Metro', 'open', ['Meera']],
      ['New Delhi Railway Stn', 'full', ['Ishaan', 'Dev']],
      ['IGI Airport, T3', 'open', ['Aarav']],
      ['DLF Mall of India', 'open', ['Kabir']],
    ]);
    expect(rides.find((r) => r.destination === 'IGI Airport, T3')).toMatchObject({
      seatsTotal: 4,
      note: 'Booking an Uber XL around 5:20. Small bags only.',
    });

    // Meera's waiting request was declined when Dev took Ishaan's last seat; her DM is read-only.
    const meera = await services.accounts.findByEnrollment('E21ECEU0213');
    if (!meera) throw new Error('missing');
    const declined = (await services.chat.list(meera)).find((c) => c.subject.kind === 'ride');
    expect(declined).toMatchObject({
      role: 'rider',
      other: { name: 'Ishaan' },
      subject: { status: 'full', seatsTaken: 2, request: { status: 'declined', declinedBecauseFull: true } },
      canReply: false,
    });
    expect((await services.rides.list(meera)).find((r) => r.destination === 'New Delhi Railway Stn')).toMatchObject({
      myRequest: 'declined',
    });
  });

  it('seeds feed posts with upvotes, anonymous unless chosen otherwise', async () => {
    const repos = createMemoryRepositories();
    const services = createModuleServices(repos, { now: systemClock, log: createLogger('silent'), onRevoked: async () => {}, objects: createMemoryObjectStore(systemClock) });
    await seedDev(repos, services);
    const kabir = await services.accounts.findByEnrollment('E23BBAU0107');
    if (!kabir) throw new Error('missing');
    const { posts } = await services.feed.list(kabir, { sort: 'hot' });
    expect(posts).toHaveLength(DEV_POSTS.length);
    expect(posts[0]).toMatchObject({ flair: 'food', upvotes: 3, upvotedByMe: true, author: { kind: 'anonymous' } });
    expect(posts.find((p) => p.flair === 'event')?.author).toEqual({ kind: 'enrollment', enrollment: 'E22CSEU0451' });
    expect(posts.filter((p) => p.isMine)).toHaveLength(1);

    const poll = posts.find((p) => p.poll)?.poll;
    expect(poll).toMatchObject({ status: 'voted', totalVotes: 3, options: [{ votes: 1 }, { votes: 0 }, { votes: 2 }] });

    const library = posts.find((p) => p.text.startsWith('Is the library open'));
    expect(library?.replyCount).toBe(5);
    const thread = await services.threads.list(kabir, library!.id, 'top');
    const byText = (start: string) => thread.find((r) => r.text.startsWith(start))!;
    const first = byText('Till 2 am');
    expect(first).toMatchObject({ author: { kind: 'anonymous' }, isOp: false, parentId: null, replyingTo: null });
    expect(byText('Carry your ID')).toMatchObject({ author: { kind: 'anonymous' }, parentId: null });
    expect(byText('Is the reading room')).toMatchObject({ author: { kind: 'anonymous' }, parentId: first.id });
    expect(byText('Thanks!')).toMatchObject({ author: { kind: 'anonymous' }, isOp: true, parentId: first.id });
    // A reply to a reply stays under the first-level reply.
    expect(byText('Reading room closes')).toMatchObject({
      author: { kind: 'enrollment', enrollment: 'E21ECEU0213' },
      parentId: first.id,
      replyingTo: { author: { kind: 'anonymous' }, isOp: false },
    });

    // The two replies to Kabir's post ring his bell; his own reply in the thread doesn't. (The seed's
    // upvotes, seat and game requests and DMs ring it too.)
    const bell = await services.notifications.list(kabir);
    expect(bell.filter((n) => n.kind === 'reply_to_post').map((n) => [n.kind, n.href, n.read])).toEqual([
      ['reply_to_post', `/post/${library!.id}`, false],
      ['reply_to_post', `/post/${library!.id}`, false],
    ]);
  });

  it('schedules seeded games in Indian time, never in the past', () => {
    const now = new Date('2026-11-29T12:00:00Z'); // 17:30 IST
    expect(istTime(now, 1, 19, 0).toISOString()).toBe('2026-11-30T13:30:00.000Z');
    expect(istTime(now, 1, 6, 30).toISOString()).toBe('2026-11-30T01:00:00.000Z');
    expect(istTime(now, 3, 16, 0).toISOString()).toBe('2026-12-02T10:30:00.000Z');
    const late = new Date('2026-11-29T15:00:00Z'); // 20:30 IST, so today 19:00 has passed
    expect(istTime(late, 0, 19, 0).toISOString()).toBe('2026-11-30T13:30:00.000Z');
  });

  it('makes active student accounts with a dev oid, a masked email and an author id', async () => {
    const repos = createMemoryRepositories();
    const services = createModuleServices(repos, { now: systemClock, log: createLogger('silent'), onRevoked: async () => {}, objects: createMemoryObjectStore(systemClock) });
    await seedDev(repos, services);
    for (const dev of DEV_ACCOUNTS) {
      const account = await repos.accounts.findByOid(`dev:${dev.enrollment}`);
      expect(account).toMatchObject({
        status: 'active',
        kind: 'student',
        enrollment: dev.enrollment,
        fullName: dev.fullName,
        maskedEmail: `${dev.enrollment[0]}••••••@bennett.edu.in`,
        authorId: expect.any(String),
      });
    }
  });
});
