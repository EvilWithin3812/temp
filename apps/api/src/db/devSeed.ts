import type { CreateListingInput } from '@circle/shared';
import type { Repositories, Services } from '../container';
import { DEV_ACCOUNTS } from '../modules/accounts';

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

/**
 * Seeds the dev test students and a few listings. Idempotent: accounts are upserted by
 * enrollment, and a listing is skipped when its seller already has one with the same title.
 * Listings go through the market service, so status changes still use the state machine.
 */
export async function seedDev(repos: Repositories, services: Services): Promise<{ accounts: number; listings: number }> {
  for (const a of DEV_ACCOUNTS) await repos.accounts.upsertByEnrollment(a);

  let created = 0;
  for (const l of DEV_LISTINGS) {
    const seller = await services.accounts.findByEnrollment(l.seller);
    if (!seller) throw new Error(`Seed seller ${l.seller} missing`);
    const existing = await repos.market.listBySeller(seller.accountId);
    if (existing.some((e) => e.title === l.input.title)) continue;
    const listing = await services.market.create(seller, l.input);
    if (l.sold) await services.market.markSold(seller, listing.id);
    created++;
  }
  return { accounts: DEV_ACCOUNTS.length, listings: created };
}
