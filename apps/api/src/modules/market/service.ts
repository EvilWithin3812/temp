import { isListingVisible, SOLD_LISTING_VISIBLE_MS, type CreateListingInput, type Listing } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import { transition } from './listingState';
import type { MarketRepository } from './repository';
import type { ListingRecord, ListingSummary } from './types';

/** Public interface of the market module (the chat module uses `getSummary` only). */
export interface MarketService {
  /** Visible listings (`isListingVisible`), newest first. */
  list(viewer: Viewer): Promise<Listing[]>;
  /** Students only (403 for staff): every listing shows the seller's enrollment number. */
  create(viewer: Viewer, input: CreateListingInput): Promise<Listing>;
  /** Seller only (403), must be active (409), unknown id → 404. */
  markSold(viewer: Viewer, listingId: string): Promise<Listing>;
  getSummary(listingId: string): Promise<ListingSummary | null>;
}

export interface MarketServiceDeps {
  repo: MarketRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  now: Clock;
}

export function createMarketService({ repo, accounts, now }: MarketServiceDeps): MarketService {
  async function toListings(viewer: Viewer, rows: ListingRecord[]): Promise<Listing[]> {
    const profiles = await accounts.getPublicProfiles(rows.map((r) => r.sellerAuthorId));
    return rows.flatMap((r) => {
      const seller = profiles.get(r.sellerAuthorId)?.enrollment;
      if (!seller) return []; // seller gone or without one: never show a listing without its enrollment number
      const listing: Listing = {
        id: r.id,
        title: r.title,
        pricePaise: r.pricePaise,
        category: r.category,
        condition: r.condition,
        photoLabels: r.photoLabels,
        seller,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        isMine: r.sellerAuthorId === viewer.authorId,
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
      if (viewer.enrollment === null) {
        throw new AppError(
          'forbidden',
          "Staff and faculty can't sell on Buy & Sell: every listing shows the seller's enrollment number.",
        );
      }
      const details = input.details?.trim();
      const row = await repo.insert({
        sellerAuthorId: viewer.authorId,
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
      if (current.sellerAuthorId !== viewer.authorId) {
        throw new AppError('forbidden', 'Only the seller can mark this listing sold');
      }
      const next = transition(current.status, 'sold');
      const updated = await repo.updateStatus(listingId, current.status, next, now());
      if (!updated) throw new AppError('conflict', 'This listing changed meanwhile; refresh and try again');
      return toListing(viewer, updated);
    },

    async getSummary(listingId) {
      const r = await repo.findById(listingId);
      return r
        ? { id: r.id, title: r.title, pricePaise: r.pricePaise, status: r.status, sellerAuthorId: r.sellerAuthorId }
        : null;
    },
  };
}
