import { useState } from 'react';
import type { LostItem, PublicAuthor } from '@circle/shared';
import { FilterBar, FilterMenu, useToast, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import { LOST_FILTERS, type LostFilter } from './filters';
import { useLostItems } from './hooks';
import { ListState } from './ListState';
import s from './Explore.module.css';

/** Lost & Found: items people reply to. Anonymous by default. */
export function LostSection() {
  const [kind, setKind] = useState<LostFilter>('all');
  const items = useLostItems();
  const toast = useToast();
  const visible = (items.data ?? []).filter((i) => kind === 'all' || i.kind === kind);

  return (
    <>
      <div className={s.filters}>
        <FilterBar>
          <FilterMenu label="Lost or found" options={LOST_FILTERS} value={kind} onChange={setKind} />
        </FilterBar>
      </div>
      <ListState
        isPending={items.isPending}
        isError={items.isError}
        isEmpty={visible.length === 0}
        noun="items"
        emptyText="Nothing here right now."
      >
        <ul className={s.grid} aria-label="Lost and found items">
          {visible.map((item) => (
            <li key={item.id}>
              <LostCard item={item} onOpen={() => toast('Opens the item thread, where you reply to claim it.')} />
            </li>
          ))}
        </ul>
      </ListState>
    </>
  );
}

function LostCard({ item, onOpen }: { item: LostItem; onOpen: () => void }) {
  const found = item.kind === 'found';
  return (
    <button type="button" className={s.lostItem} onClick={onOpen}>
      <span
        className={cx(s.lostPhoto, !item.imageLabel && s.lostPhotoNone)}
        role="img"
        aria-label={item.imageLabel ? `Photo of ${item.imageLabel.toLowerCase()}` : 'No photo'}
      />
      <span className={s.lostBody}>
        <span className={cx(s.lostKind, found && s.lostKindFound)}>{found ? 'FOUND' : 'LOST'}</span>
        <span className={s.lostWhat}>{item.what}</span>
        <span className={s.small}>{item.where} · {timeAgo(item.when)}</span>
        <AuthorLine author={item.author} />
      </span>
    </button>
  );
}

/** "Anonymous", or the enrollment number with the verified check. Never anything else. */
function AuthorLine({ author }: { author: PublicAuthor }) {
  switch (author.kind) {
    case 'enrollment':
      return (
        <span className={s.seller}>
          <VerifiedCheck size={12} />
          {author.enrollment}
        </span>
      );
    case 'anonymous':
      return <span className={s.small}>Anonymous</span>;
    case 'anon_label':
      return <span className={s.small}>Anon {author.label}</span>;
  }
}
