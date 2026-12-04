import { CHAT_KEEP_AFTER_ITEM_MS, isListingVisible, SOLD_LISTING_VISIBLE_MS, type CreateListingInput, type Listing } from '@circle/shared';
import type { Clock } from '../../clock';
import type { LinkPreview } from '../../http/sharePage';
import type { UnitOfWork } from '../../db/transaction';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { DmDirectory } from '../chat';
import type { MediaAttacher } from '../media';
import { transition } from './listingState';
import type { MarketRepository } from './repository';
import type { ListingRecord, ListingSummary } from './types';
import type { StatsCounter } from '../stats';

/** Public interface of the market module (the chat module reads listings via `getSummary` only). */
export interface MarketService {
  /** Visible listings (`isListingVisible`), newest first. */
  list(viewer: Viewer): Promise<Listing[]>;
  /**
   * Students only (403 for staff): every listing shows the seller's enrollment number. With
   * `photoIds`, the listing and its photos are created together (see MediaAttacher.attach).
   */
  create(viewer: Viewer, input: CreateListingInput): Promise<Listing>;
  /** Seller only (403), must be active (409), unknown id → 404. */
  markSold(viewer: Viewer, listingId: string): Promise<Listing>;
  /**
   * "Message seller": get-or-create the viewer's DM about a listing. 404 unknown, 403 own
   * listing or staff (both sides see each other's enrollment number), 409 not active (unless
   * the DM already exists). Market decides whether a new DM may be opened (it owns the
   * listing's state); chat's `DmDirectory` owns the conversation itself.
   */
  openConversation(viewer: Viewer, listingId: string): Promise<{ conversationId: string }>;
  getSummary(listingId: string): Promise<ListingSummary | null>;
  /**
   * What a shared link may show (decision 43): an active listing's title, price and first photo.
   * Never the seller (no name or enrollment number). Null once sold, withdrawn or expired.
   */
  linkPreview(listingId: string): Promise<LinkPreview | null>;
  /**
   * Of `listingIds`, those whose chats are due to be erased at `at` (decision 45): sold more than
   * 3 days ago. (Listings can't be withdrawn or expire yet; when they can, stamp the time and add it here.)
   */
  chatsDueAmong(listingIds: readonly string[], at: Date): Promise<string[]>;
}

export interface MarketServiceDeps {
  repo: MarketRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  dms: DmDirectory;
  media: MediaAttacher;
  /** Makes a listing and its photos one all-or-nothing write. */
  transaction: UnitOfWork;
  /** Admin page counters: listings, items sold, Buy & Sell opened. */
  stats: StatsCounter;
  now: Clock;
}

export function createMarketService({ repo, accounts, dms, media, transaction, stats, now }: MarketServiceDeps): MarketService {
  async function toListings(viewer: Viewer, rows: ListingRecord[]): Promise<Listing[]> {
    const [profiles, photoUrls] = await Promise.all([
      accounts.getPublicProfiles(rows.map((r) => r.sellerAuthorId)),
      media.urlsFor('listing', rows.map((r) => r.id)),
    ]);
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
        photoUrls: photoUrls.get(r.id) ?? [],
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
      const listings = await toListings(viewer, visible);
      await stats.count('open.sell');
      return listings;
    },

    async create(viewer, input) {
      if (viewer.enrollment === null) {
        throw new AppError(
          'forbidden',
          "Staff and faculty can't sell on Buy & Sell: every listing shows the seller's enrollment number.",
        );
      }
      const details = input.details?.trim();
      const { photoIds } = input;
      // All or nothing: a photo that can't be used rolls the listing back too.
      const row = await transaction.run(async () => {
        const inserted = await repo.insert({
          sellerAuthorId: viewer.authorId,
          title: input.title,
          pricePaise: input.pricePaise,
          category: input.category,
          condition: input.condition,
          details: details ? details : null,
          photoLabels: input.photoLabels,
          createdAt: now(),
        });
        if (photoIds?.length) await media.attach(viewer.authorId, { purpose: 'listing', id: inserted.id }, photoIds);
        return inserted;
      });
      await stats.count('listing.created');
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
      await stats.count('listing.sold');
      return toListing(viewer, updated);
    },

    async openConversation(viewer, listingId) {
      if (viewer.enrollment === null) {
        throw new AppError(
          'forbidden',
          "Staff and faculty can't message on Buy & Sell: both sides see each other's enrollment number.",
        );
      }
      const listing = await repo.findById(listingId);
      if (!listing) throw new AppError('not_found', 'Listing not found');
      if (listing.sellerAuthorId === viewer.authorId) {
        throw new AppError('forbidden', "You can't message yourself about your own listing");
      }
      const subject = { kind: 'listing', id: listingId } as const;
      const existing = await dms.findFor({ subject, starterAuthorId: viewer.authorId, ownerAuthorId: listing.sellerAuthorId });
      if (existing) return { conversationId: existing };
      if (listing.status !== 'active') throw new AppError('conflict', 'This listing is no longer available');
      return dms.openFor({ subject, starterAuthorId: viewer.authorId, ownerAuthorId: listing.sellerAuthorId });
    },

    async chatsDueAmong(listingIds, at) {
      return repo.soldBefore(listingIds, new Date(at.getTime() - CHAT_KEEP_AFTER_ITEM_MS));
    },

    async linkPreview(listingId) {
      const r = await repo.findById(listingId);
      if (!r || r.status !== 'active') return null;
      const photo = (await media.urlsFor('listing', [r.id])).get(r.id)?.[0] ?? null;
      const price = `₹${Math.round(r.pricePaise / 100).toLocaleString('en-IN')}`;
      return {
        title: r.title,
        description: `${price} · Buy & Sell`,
        imageUrl: photo,
        card: { chip: 'Buy & Sell', text: `${r.title} · ${price}`, colours: { fill: '#FAC775', text: '#633806' } },
      };
    },

    async getSummary(listingId) {
      const r = await repo.findById(listingId);
      return r
        ? { id: r.id, title: r.title, pricePaise: r.pricePaise, status: r.status, sellerAuthorId: r.sellerAuthorId }
        : null;
    },
  };
}
