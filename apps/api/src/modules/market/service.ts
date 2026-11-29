import { isListingVisible, SOLD_LISTING_VISIBLE_MS, type CreateListingInput, type Listing } from '@circle/shared';
import type { Clock } from '../../clock';
import type { AccountsService } from '../accounts';
import type { DmDirectory } from '../chat';
import type { Viewer } from '../../auth/requireUser';
import { AppError } from '../../http/errors';
import { transition } from './listingState';
import type { MarketRepository } from './repository';
import type { ListingRecord, ListingSummary } from './types';

/** Public interface of the market module (the chat module reads listings via `getSummary` only). */
export interface MarketService {
  /** Visible listings (`isListingVisible`), newest first. */
  list(viewer: Viewer): Promise<Listing[]>;
  create(viewer: Viewer, input: CreateListingInput): Promise<Listing>;
  /** Seller only (403), must be active (409), unknown id → 404. */
  markSold(viewer: Viewer, listingId: string): Promise<Listing>;
  /**
   * "Message seller": get-or-create the viewer's DM about a listing. 404 unknown, 403 own
   * listing, 409 not active (unless the DM already exists). Market decides whether a new DM may
   * be opened (it owns the listing's state); chat's `DmDirectory` owns the conversation itself.
   */
  openConversation(viewer: Viewer, listingId: string): Promise<{ conversationId: string }>;
  getSummary(listingId: string): Promise<ListingSummary | null>;
}

export interface MarketServiceDeps {
  repo: MarketRepository;
  accounts: AccountsService;
  dms: DmDirectory;
  now: Clock;
}

export function createMarketService({ repo, accounts, dms, now }: MarketServiceDeps): MarketService {
  async function toListings(viewer: Viewer, rows: ListingRecord[]): Promise<Listing[]> {
    const profiles = await accounts.getPublicProfiles(rows.map((r) => r.sellerAccountId));
    return rows.flatMap((r) => {
      const seller = profiles.get(r.sellerAccountId);
      if (!seller) return []; // seller account gone: don't show a listing without its enrollment number
      const listing: Listing = {
        id: r.id,
        title: r.title,
        pricePaise: r.pricePaise,
        category: r.category,
        condition: r.condition,
        photoLabels: r.photoLabels,
        seller: seller.enrollment,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        isMine: r.sellerAccountId === viewer.accountId,
      };
      if (r.details !== null) listing.details = r.details;
      if (r.soldAt) listing.soldAt = r.soldAt.toISOString();
      return [listing];
    });
  }

  async function toListing(viewer: Viewer, row: ListingRecord): Promise<Listing> {
    const [listing] = await toListings(viewer, [row]);
    if (!listing) throw new Error('Listing seller not found');
    return listing;
  }

  return {
    async list(viewer) {
      const at = now();
      const rows = await repo.listBrowsable(new Date(at.getTime() - SOLD_LISTING_VISIBLE_MS));
      const visible = rows.filter((r) =>
        isListingVisible({ status: r.status, soldAt: r.soldAt?.toISOString() }, at),
      );
      return toListings(viewer, visible);
    },

    async create(viewer, input) {
      const details = input.details?.trim();
      const row = await repo.insert({
        sellerAccountId: viewer.accountId,
        title: input.title,
        pricePaise: input.pricePaise,
        category: input.category,
        condition: input.condition,
        details: details ? details : null,
        photoLabels: input.photoLabels,
        createdAt: now(),
      });
      return toListing(viewer, row);
    },

    async markSold(viewer, listingId) {
      const current = await repo.findById(listingId);
      if (!current) throw new AppError('not_found', 'Listing not found');
      if (current.sellerAccountId !== viewer.accountId) {
        throw new AppError('forbidden', 'Only the seller can mark this listing sold');
      }
      const next = transition(current.status, 'sold');
      const updated = await repo.updateStatus(listingId, current.status, next, now());
      if (!updated) throw new AppError('conflict', 'This listing changed meanwhile; refresh and try again');
      return toListing(viewer, updated);
    },

    async openConversation(viewer, listingId) {
      const listing = await repo.findById(listingId);
      if (!listing) throw new AppError('not_found', 'Listing not found');
      if (listing.sellerAccountId === viewer.accountId) {
        throw new AppError('forbidden', "You can't message yourself about your own listing");
      }
      const subject = { kind: 'listing', id: listingId } as const;
      const existing = await dms.findFor(subject, viewer.accountId);
      if (existing) return { conversationId: existing };
      if (listing.status !== 'active') throw new AppError('conflict', 'This listing is no longer available');
      return dms.openFor({ subject, starterAccountId: viewer.accountId, ownerAccountId: listing.sellerAccountId });
    },

    async getSummary(listingId) {
      const r = await repo.findById(listingId);
      return r
        ? { id: r.id, title: r.title, pricePaise: r.pricePaise, status: r.status, sellerAccountId: r.sellerAccountId }
        : null;
    },
  };
}
