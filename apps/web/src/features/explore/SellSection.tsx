import { useState } from 'react';
import { LISTING_CATEGORIES, type Listing } from '@circle/shared';
import { ApiError } from '../../api';
import { Card, FilterBar, FilterMenu, Icon, useToast, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { rupees, timeAgo } from '../../lib/format';
import { categoryLabel } from '../create/sellDraft';
import { useMe } from '../session/hooks';
import { useShareLink } from '../share/shareLink';
import { listingShare } from '../share/targets';
import { useListings, useMessageSeller } from './hooks';
import { ListState } from './ListState';
import { MarkSoldSheet } from './MarkSoldSheet';
import s from './Explore.module.css';

type CategoryFilter = 'all' | (typeof LISTING_CATEGORIES)[number];
const CATEGORY_FILTERS: ReadonlyArray<{ value: CategoryFilter; label: string }> = [
  { value: 'all', label: 'Any category' },
  ...LISTING_CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) })),
];

const MESSAGE_ERRORS: Partial<Record<ApiError['code'], string>> = {
  conflict: 'This item was just sold.',
  forbidden: "That's your own listing.",
};

/**
 * Buy & Sell: two-column grid. Never anonymous: every card shows the seller's enrollment number.
 * The API returns visible listings only (active, or SOLD for 3 days), so there's no status filter here.
 */
export function SellSection() {
  const [category, setCategory] = useState<CategoryFilter>('all');
  // Saved listings live only for this visit until the API has a save endpoint.
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmSold, setConfirmSold] = useState<Listing | null>(null);
  const listings = useListings();
  const messageSeller = useMessageSeller();
  const toast = useToast();
  // Buy & Sell chats show each side's enrollment number; staff and faculty have none.
  const isStaff = useMe().data?.kind === 'staff';
  const visible = (listings.data ?? []).filter((l) => category === 'all' || l.category === category);

  const onMessage = (listingId: string) => {
    if (isStaff) {
      toast("Buy & Sell is for students for now: it shows an enrollment number, and your account doesn't have one.");
      return;
    }
    messageSeller.mutate(listingId, {
      onError: (err) => toast((err instanceof ApiError && MESSAGE_ERRORS[err.code]) || "Couldn't open the chat. Try again in a moment."),
    });
  };

  return (
    <>
      <div className={s.filters}>
        <FilterBar>
          <FilterMenu label="Category" options={CATEGORY_FILTERS} value={category} onChange={setCategory} />
        </FilterBar>
      </div>
      <ListState
        isPending={listings.isPending}
        isError={listings.isError}
        isEmpty={visible.length === 0}
        noun="listings"
        emptyText="Nothing listed here yet. Sell something?"
      >
        <ul className={s.grid} aria-label="Listings">
          {visible.map((l) => (
            <ListingCard
              key={l.id}
              listing={l}
              saved={saved.has(l.id)}
              onToggleSave={() => {
                const next = new Set(saved);
                if (next.delete(l.id)) {
                  toast('Removed from saved');
                } else {
                  next.add(l.id);
                  toast('Saved');
                }
                setSaved(next);
              }}
              opening={messageSeller.isPending && messageSeller.variables === l.id}
              onMessage={() => onMessage(l.id)}
              onMarkSold={() => setConfirmSold(l)}
            />
          ))}
        </ul>
      </ListState>
      <p className={s.footNote}>Meet on campus and pay in person. Cirxle never handles payments.</p>
      <MarkSoldSheet listing={confirmSold} onClose={() => setConfirmSold(null)} />
    </>
  );
}

interface ListingCardProps {
  listing: Listing;
  saved: boolean;
  onToggleSave: () => void;
  /** Opening the DM for this listing is in flight. */
  opening: boolean;
  onMessage: () => void;
  onMarkSold: () => void;
}

function ListingCard({ listing, saved, onToggleSave, opening, onMessage, onMarkSold }: ListingCardProps) {
  const sold = listing.status === 'sold';
  const share = useShareLink();
  // Only while it's for sale: never on a sold listing.
  const shareTarget = listingShare(listing);
  // The first real photo is the cover; until there is one, a plain placeholder.
  const cover = listing.photoUrls[0];
  return (
    <Card as="li" className={cx(s.listing, sold && s.listingSold)} aria-label={listing.title}>
      <div className={s.photoWrap}>
        {cover ? (
          <img className={cx(s.photo, s.photoImg)} src={cover} alt={listing.photoLabels[0] ?? `Photo of ${listing.title.toLowerCase()}`} loading="lazy" decoding="async" />
        ) : (
          <span className={s.photo} role="img" aria-label={`Photo of ${listing.title.toLowerCase()}`} />
        )}
        {sold && <span className={s.soldBadge}>SOLD</span>}
        <button type="button" className={s.saveButton} aria-pressed={saved} aria-label={`Save ${listing.title}`} onClick={onToggleSave}>
          <Icon name="heart" size={16} strokeWidth={2} fill={saved ? 'currentColor' : 'none'} />
        </button>
        {shareTarget && (
          <button type="button" className={cx(s.saveButton, s.shareButton)} aria-label={`Share ${listing.title}`} onClick={() => void share(shareTarget)}>
            <Icon name="share" size={16} strokeWidth={2} />
          </button>
        )}
      </div>
      <div className={s.listingBody}>
        <span className={s.price}>{rupees(listing.pricePaise)}</span>
        <span className={s.listingTitle}>{listing.title}</span>
        <span className={s.small}>{listing.condition} · {timeAgo(listing.createdAt)}</span>
        <span className={s.seller}>
          <VerifiedCheck size={12} />
          {listing.seller}
        </span>
      </div>
      {sold ? (
        <span className={cx(s.pill, s.pillMuted)}>Sold</span>
      ) : listing.isMine ? (
        <button type="button" className={cx(s.pill, s.pillOutline)} onClick={onMarkSold}>Mark as sold</button>
      ) : (
        <button type="button" className={cx(s.pill, s.pillSoft)} disabled={opening} aria-busy={opening} onClick={onMessage}>
          Message seller
        </button>
      )}
    </Card>
  );
}
