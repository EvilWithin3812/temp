import { MATCH_LIST_GRACE_MS, type CreateListingInput, type CreateMatchInput } from '@circle/shared';
import type { Clock } from '../clock';
import type { ModuleServices, Repositories } from '../container';
import { DEV_ACCOUNTS, devMicrosoftProfile, type AccountRef, type AccountsService } from '../modules/accounts';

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
 * Seeds the dev test students, a few listings and a few matches. Idempotent: a listing is skipped
 * when its seller already has one with the same title; a match when its organizer already has an
 * upcoming (recruiting / full) match of that sport, so re-running after the seeded games have
 * passed creates fresh ones. Everything goes through the services, so status changes still use
 * the state machines. Match times are relative to `now`, in Indian time.
 */
export async function seedDev(
  repos: Repositories,
  services: ModuleServices,
  now: Clock = () => new Date(),
): Promise<{ accounts: number; listings: number; matches: number }> {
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
  return { accounts: refs.length, listings, matches };
}
