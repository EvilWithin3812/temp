import { useState } from 'react';
import { LISTING_CATEGORIES, type Listing } from '@circle/shared';
import { Card, FilterBar, FilterMenu, Icon, useToast, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { rupees, timeAgo } from '../../lib/format';
import { categoryLabel } from '../create/sellDraft';
import { useListings } from './hooks';
import { ListState } from './ListState';
import s from './Explore.module.css';

type CategoryFilter = 'all' | (typeof LISTING_CATEGORIES)[number];
const CATEGORY_FILTERS: ReadonlyArray<{ value: CategoryFilter; label: string }> = [
  { value: 'all', label: 'Any category' },
  ...LISTING_CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) })),
];

/** Only live and sold listings show; withdrawn and expired ones are the seller's business. */
const isShown = (l: Listing) => l.status === 'active' || l.status === 'sold';

/** Buy & Sell: two-column grid. Never anonymous: every card shows the seller's enrollment number. */
export function SellSection() {
  const [category, setCategory] = useState<CategoryFilter>('all');
  // Saved listings live only for this visit until the API has a save endpoint.
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());
  const listings = useListings();
  const toast = useToast();
  const visible = (listings.data ?? []).filter((l) => isShown(l) && (category === 'all' || l.category === category));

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
              onMessage={() => toast('Simulated: a chat with the seller opens here.')}
            />
          ))}
        </ul>
      </ListState>
      <p className={s.footNote}>Meet on campus and pay in person. Bennett Circle doesn't handle payments or delivery.</p>
    </>
  );
}

interface ListingCardProps {
  listing: Listing;
  saved: boolean;
  onToggleSave: () => void;
  onMessage: () => void;
}

function ListingCard({ listing, saved, onToggleSave, onMessage }: ListingCardProps) {
  const sold = listing.status === 'sold';
  return (
    <Card as="li" className={cx(s.listing, sold && s.listingSold)} aria-label={listing.title}>
      <div className={s.photoWrap}>
        <span className={s.photo} role="img" aria-label={`Photo of ${listing.title.toLowerCase()}`} />
        {sold && <span className={s.soldBadge}>SOLD</span>}
        <button type="button" className={s.saveButton} aria-pressed={saved} aria-label={`Save ${listing.title}`} onClick={onToggleSave}>
          <Icon name="heart" size={16} strokeWidth={2} fill={saved ? 'currentColor' : 'none'} />
        </button>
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
        <span className={cx(s.pill, s.pillMuted)}>Your listing</span>
      ) : (
        <button type="button" className={cx(s.pill, s.pillSoft)} onClick={onMessage}>Message seller</button>
      )}
    </Card>
  );
}
