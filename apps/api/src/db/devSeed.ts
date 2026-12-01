import {
  MATCH_LIST_GRACE_MS,
  MY_LISTS_MAX,
  type CreateListingInput,
  type CreateMatchInput,
  type CreatePostInput,
  type CreateRideInput,
} from '@circle/shared';
import type { Clock } from '../clock';
import type { ModuleServices, Repositories } from '../container';
import { DEV_ACCOUNTS, devMicrosoftProfile, type AccountRef, type AccountsService } from '../modules/accounts';
import { RIDE_LIST_GRACE_MS } from '../modules/rides';

interface SeedListing {
  seller: string;
  input: CreateListingInput;
  sold?: boolean;
}

const rupees = (r: number) => r * 100;

export const DEV_LISTINGS: readonly SeedListing[] = [
  { seller: 'E22CSEU0451', input: { title: 'Keychron K2 keyboard, brown switches', pricePaise: rupees(3200), category: 'Electronics', condition: 'Like new', photoLabels: ['Keyboard'] } },
  { seller: 'E24BBAU0332', input: { title: 'DBMS + OS textbooks, set of two', pricePaise: rupees(450), category: 'Books', condition: 'Good', photoLabels: ['Books'] } },
  { seller: 'E23MECU0118', input: { title: 'Hercules cycle with lock', pricePaise: rupees(2800), category: 'Cycles', condition: 'Used', photoLabels: ['Cycle'] } },
  { seller: 'E25CSEU0907', input: { title: 'Casio fx-991EX calculator', pricePaise: rupees(900), category: 'Electronics', condition: 'Like new', photoLabels: ['Calculator'] } },
  { seller: 'E23BBAU0107', input: { title: 'Study lamp + extension board', pricePaise: rupees(350), category: 'Hostel', condition: 'Good', photoLabels: ['Lamp'] } },
  { seller: 'E21ECEU0213', input: { title: 'Mini fridge, 50 L', pricePaise: rupees(4500), category: 'Hostel', condition: 'Used', photoLabels: ['Fridge'] }, sold: true },
];

interface SeedLostItem {
  poster: string;
  kind: 'lost' | 'found';
  what: string;
  where: string;
  hoursAgo: number;
  checkQuestion?: string;
  anonymous: boolean;
}

/** Lost & Found posts (no photos). Riya's found earbuds are anonymous and ask a check question. */
export const DEV_LOST_ITEMS: readonly SeedLostItem[] = [
  { poster: 'E24BBAU0332', kind: 'found', what: 'Black earbuds case', where: 'Library, 2nd floor stairs', hoursAgo: 2, checkQuestion: 'What sticker is on the back?', anonymous: true },
  { poster: 'E23MECU0118', kind: 'lost', what: 'Blue steel water bottle', where: 'Block C, room 104', hoursAgo: 26, anonymous: false },
  { poster: 'E21ECEU0213', kind: 'found', what: 'Student ID card, CSE', where: 'Mess counter', hoursAgo: 5, checkQuestion: 'What is the name on the card?', anonymous: false },
  { poster: 'E25CSEU0907', kind: 'lost', what: 'Grey hoodie', where: 'Near the cricket nets', hoursAgo: 50, anonymous: true },
];

interface SeedReply {
  author: string;
  text: string;
  anonymous: boolean;
  /** Index of an earlier reply in the same list that this answers; none = answers the post. */
  to?: number;
}

interface SeedPost {
  author: string;
  input: CreatePostInput;
  /** Accounts that upvote it. */
  upvoters?: string[];
  /** Votes on its poll: option index per voter. */
  votes?: Array<{ voter: string; option: number }>;
  replies?: SeedReply[];
}

/**
 * Feed posts, mostly anonymous; Aarav's Event post shows his enrollment number. Kabir's library
 * question has a thread (two anonymous repliers, the anonymous OP, a named reply and a reply to a reply);
 * Riya's mess poll has a few votes.
 */
export const DEV_POSTS: readonly SeedPost[] = [
  {
    author: 'E23BBAU0107',
    input: { flair: 'question', text: 'Is the library open past midnight during end-sems?', anonymous: true },
    upvoters: ['E22CSEU0451', 'E24BBAU0332'],
    replies: [
      { author: 'E22CSEU0451', text: 'Till 2 am from next week, the notice is on the ground floor.', anonymous: true },
      { author: 'E24BBAU0332', text: 'Is the reading room open too?', anonymous: true, to: 0 },
      { author: 'E23BBAU0107', text: 'Thanks! That helps a lot.', anonymous: true, to: 0 },
      { author: 'E21ECEU0213', text: 'Reading room closes at midnight.', anonymous: false, to: 1 },
      { author: 'E22CSEU0451', text: 'Carry your ID, they check after 11.', anonymous: true },
    ],
  },
  { author: 'E24BBAU0332', input: { flair: 'food', text: 'The new Maggi counter near Block C is actually good. Try the cheese one.', anonymous: true }, upvoters: ['E23BBAU0107', 'E21ECEU0213', 'E25CSEU0907'] },
  { author: 'E22CSEU0451', input: { flair: 'event', text: 'Open mic at the amphitheatre on Friday, 7 pm. Bring your own songs.', anonymous: false }, upvoters: ['E23MECU0118'] },
  { author: 'E21ECEU0213', input: { flair: 'rant', text: 'Why does the hostel wifi die every night at 11?', anonymous: true } },
  { author: 'E25CSEU0907', input: { flair: 'academics', text: 'Anyone have notes for Discrete Maths unit 3?', anonymous: true } },
  {
    author: 'E24BBAU0332',
    input: { flair: 'food', text: 'Best mess day of the week?', anonymous: true, pollOptions: ['Monday', 'Wednesday', 'Sunday'], pollDays: 3 },
    votes: [
      { voter: 'E23BBAU0107', option: 2 },
      { voter: 'E22CSEU0451', option: 2 },
      { voter: 'E23MECU0118', option: 0 },
    ],
  },
];

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * `dayOffset` days from today (Indian time) at hh:mm IST. A time that has already passed
 * (e.g. "today 19:00" seeded at 21:00) moves to the next day, so seeded games are upcoming.
 */
export function istTime(now: Date, dayOffset: number, hh: number, mm: number): Date {
  const local = new Date(now.getTime() + IST_OFFSET_MS);
  const at = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayOffset, hh, mm) - IST_OFFSET_MS,
  );
  return at > now ? at : new Date(at.getTime() + DAY_MS);
}

interface SeedMatch {
  organizer: string;
  sport: CreateMatchInput['sport'];
  when: [dayOffset: number, hh: number, mm: number];
  playersTotal: number;
  playersAlreadyIn: number;
  /** Players who send "I'm in"; `accepted` ones the organizer accepts. */
  requests?: Array<{ player: string; accepted?: boolean; message?: string }>;
}

export const DEV_MATCHES: readonly SeedMatch[] = [
  // Aarav's badminton doubles: need 1.
  { organizer: 'E22CSEU0451', sport: 'Badminton', when: [1, 19, 0], playersTotal: 4, playersAlreadyIn: 3 },
  // Meera's 5-a-side football: need 3.
  { organizer: 'E21ECEU0213', sport: 'Football', when: [1, 6, 30], playersTotal: 10, playersAlreadyIn: 7 },
  // Kabir's cricket, with Riya's pending request and her DM.
  {
    organizer: 'E23BBAU0107',
    sport: 'Cricket',
    when: [3, 16, 0],
    playersTotal: 8,
    playersAlreadyIn: 5,
    requests: [{ player: 'E24BBAU0332', message: 'Can I join? I bowl medium pace.' }],
  },
  // Full (sorts last): Ishaan + Dev, who was accepted. `createMatchInput` needs at least one
  // open spot, so the second player comes in through the real request flow.
  {
    organizer: 'E25CSEU0907',
    sport: 'Table tennis',
    when: [1, 17, 30],
    playersTotal: 2,
    playersAlreadyIn: 1,
    requests: [{ player: 'E23MECU0118', accepted: true }],
  },
];

interface SeedRide {
  owner: string;
  input: Omit<CreateRideInput, 'departAt'>;
  when: [dayOffset: number, hh: number, mm: number];
  /** Riders who "Ask for a seat", in order; `accepted` ones the owner accepts. */
  requests?: Array<{ rider: string; accepted?: boolean; message?: string }>;
}

export const DEV_RIDES: readonly SeedRide[] = [
  // Aarav's airport run.
  {
    owner: 'E22CSEU0451',
    input: { direction: 'leaving', destination: 'IGI Airport, T3', seatsTotal: 4, note: 'Booking an Uber XL around 5:20. Small bags only.' },
    when: [2, 5, 30],
  },
  // Meera to the metro.
  { owner: 'E21ECEU0213', input: { direction: 'leaving', destination: 'Knowledge Park II Metro', seatsTotal: 3 }, when: [1, 16, 45] },
  // Kabir's mall trip, with Riya's waiting request and her DM.
  {
    owner: 'E23BBAU0107',
    input: { direction: 'leaving', destination: 'DLF Mall of India', seatsTotal: 4 },
    when: [3, 18, 0],
    requests: [{ rider: 'E24BBAU0332', message: "Hi! Can I take a seat? I'll split the fare." }],
  },
  // Full: Ishaan + Dev. Meera asked first; accepting Dev took the last seat and auto-declined her
  // (`declinedBecauseFull`), so her DM with Ishaan is read-only.
  {
    owner: 'E25CSEU0907',
    input: { direction: 'leaving', destination: 'New Delhi Railway Stn', seatsTotal: 2 },
    when: [1, 21, 0],
    requests: [{ rider: 'E21ECEU0213' }, { rider: 'E23MECU0118', accepted: true }],
  },
];

/**
 * Makes every dev test student an active account, the way a real one becomes active: a
 * (fake, `dev:` oid) Microsoft sign-in creates it, then confirming creates its author id.
 * Idempotent: existing accounts are found by oid and only confirmed if still unverified.
 */
export async function seedDevAccounts(accounts: AccountsService): Promise<AccountRef[]> {
  const refs: AccountRef[] = [];
  for (const dev of DEV_ACCOUNTS) {
    let account = await accounts.findOrCreate(devMicrosoftProfile(dev));
    if (account.status === 'unverified') {
      await accounts.confirmDetails(account.id, { fullName: dev.fullName });
      account = (await accounts.getById(account.id)) ?? account;
    }
    const ref = accounts.toRef(account);
    if (!ref) throw new Error(`Dev account ${dev.enrollment} is ${account.status}, not active`);
    refs.push(ref);
  }
  return refs;
}

/**
 * Seeds the dev test students, a few listings, matches, rides, Lost & Found posts and feed posts.
 * Idempotent (a Lost & Found post is skipped while its poster has an open one with the same text;
 * a feed post while its author has a published one with the same text): a listing is skipped
 * when its seller already has one with the same title; a match when its organizer already has an
 * upcoming (recruiting / full) match of that sport; a ride when its owner already has an upcoming
 * ride to that destination. So re-running after the seeded games and rides have passed creates
 * fresh ones. Everything goes through the services, so status changes still use the state
 * machines. Match and ride times are relative to `now`, in Indian time.
 */
export async function seedDev(
  repos: Repositories,
  services: ModuleServices,
  now: Clock = () => new Date(),
): Promise<{ accounts: number; listings: number; matches: number; rides: number; lostItems: number; posts: number }> {
  const refs = await seedDevAccounts(services.accounts);
  const byEnrollment = new Map(refs.map((r) => [r.enrollment, r]));
  const ref = (enrollment: string) => {
    const r = byEnrollment.get(enrollment);
    if (!r) throw new Error(`Seed account ${enrollment} missing`);
    return r;
  };

  let listings = 0;
  for (const l of DEV_LISTINGS) {
    const seller = ref(l.seller);
    const existing = await repos.market.listBySeller(seller.authorId);
    if (existing.some((e) => e.title === l.input.title)) continue;
    const listing = await services.market.create(seller, l.input);
    if (l.sold) await services.market.markSold(seller, listing.id);
    listings++;
  }

  let matches = 0;
  for (const m of DEV_MATCHES) {
    const organizer = ref(m.organizer);
    const since = now().getTime() - MATCH_LIST_GRACE_MS;
    const existing = await repos.sports.listByOrganizer(organizer.authorId);
    const upcoming = existing.some(
      (e) => e.sport === m.sport && (e.status === 'recruiting' || e.status === 'full') && e.startsAt.getTime() > since,
    );
    if (upcoming) continue;

    const match = await services.sports.create(organizer, {
      sport: m.sport,
      startsAt: istTime(now(), ...m.when).toISOString(),
      playersTotal: m.playersTotal,
      playersAlreadyIn: m.playersAlreadyIn,
    });
    for (const r of m.requests ?? []) {
      const player = ref(r.player);
      const { conversationId } = await services.sports.requestToJoin(player, match.id);
      if (r.message) await services.chat.send(player, conversationId, r.message);
      if (r.accepted) {
        const request = await services.sports.getRequestOf(match.id, player.authorId);
        if (!request) throw new Error('Seed request missing');
        await services.sports.decide(organizer, request.id, 'accept');
      }
    }
    matches++;
  }
  let rides = 0;
  for (const r of DEV_RIDES) {
    const owner = ref(r.owner);
    const since = now().getTime() - RIDE_LIST_GRACE_MS;
    const existing = await repos.rides.listByOwner(owner.authorId);
    const upcoming = existing.some(
      (e) =>
        e.destination === r.input.destination &&
        (e.status === 'open' || e.status === 'full' || e.status === 'closed') &&
        e.departAt.getTime() > since,
    );
    if (upcoming) continue;

    const ride = await services.rides.create(owner, { ...r.input, departAt: istTime(now(), ...r.when).toISOString() });
    for (const q of r.requests ?? []) {
      const rider = ref(q.rider);
      const { conversationId } = await services.rides.requestSeat(rider, ride.id);
      if (q.message) await services.chat.send(rider, conversationId, q.message);
      if (q.accepted) {
        const request = await services.rides.getRequestOf(ride.id, rider.authorId);
        if (!request) throw new Error('Seed seat request missing');
        await services.rides.decide(owner, request.id, 'accept');
      }
    }
    rides++;
  }

  let lostItems = 0;
  for (const l of DEV_LOST_ITEMS) {
    const poster = ref(l.poster);
    const existing = await repos.lostFound.listByPoster(poster.authorId);
    if (existing.some((e) => e.what === l.what && e.status === 'open')) continue;
    await services.lostFound.create(poster, {
      kind: l.kind,
      what: l.what,
      where: l.where,
      when: new Date(now().getTime() - l.hoursAgo * 60 * 60 * 1000).toISOString(),
      checkQuestion: l.checkQuestion,
      anonymous: l.anonymous,
    });
    lostItems++;
  }

  let posts = 0;
  for (const p of DEV_POSTS) {
    const author = ref(p.author);
    const existing = await repos.feed.listByAuthor(author.authorId, MY_LISTS_MAX);
    if (existing.some((e) => e.text === p.input.text)) continue;
    const created = await services.feed.create(author, p.input);
    for (const u of p.upvoters ?? []) await services.feed.setUpvote(ref(u), created.id, true);
    for (const v of p.votes ?? []) {
      const optionId = created.poll?.options[v.option]?.id;
      if (!optionId) throw new Error('Seed poll option missing');
      await services.feed.vote(ref(v.voter), created.id, optionId);
    }
    const replyIds: string[] = [];
    for (const r of p.replies ?? []) {
      const replyToId = r.to === undefined ? null : (replyIds[r.to] ?? null);
      const made = await services.threads.create(ref(r.author), created.id, { replyToId, text: r.text, anonymous: r.anonymous });
      replyIds.push(made.id);
    }
    posts++;
  }
  return { accounts: refs.length, listings, matches, rides, lostItems, posts };
}
