import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { LostItem, PublicAuthor } from '@circle/shared';
import { FilterBar, FilterMenu, VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { timeAgo } from '../../lib/format';
import { LostPhoto } from '../lostfound/LostPhoto';
import { closedTag, kindLabel } from '../lostfound/view';
import { LOST_FILTERS, type LostFilter } from './filters';
import { useLostItems } from './hooks';
import { ListState } from './ListState';
import s from './Explore.module.css';
import { authorDetail } from '../feed/AuthorTag';

/** Lost & Found: items people reply to privately (a DM with the poster). Anonymous by default. */
export function LostSection() {
  const [kind, setKind] = useState<LostFilter>('all');
  const items = useLostItems();
  const navigate = useNavigate();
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
              <LostCard item={item} onOpen={() => navigate(`/lost/${item.id}`)} />
            </li>
          ))}
        </ul>
      </ListState>
    </>
  );
}

function LostCard({ item, onOpen }: { item: LostItem; onOpen: () => void }) {
  const found = item.kind === 'found';
  const tag = closedTag(item);
  return (
    <button type="button" className={s.lostItem} onClick={onOpen}>
      <span className={s.lostPhoto}>
        <LostPhoto photoUrl={item.photoUrls[0] ?? null} what={item.what} />
      </span>
      <span className={s.lostBody}>
        <span className={cx(s.lostKind, found && s.lostKindFound)}>
          {kindLabel(item.kind)}
          {tag && <span className={s.lostClosed}> · {tag}</span>}
        </span>
        <span className={s.lostWhat}>{item.what}</span>
        <span className={s.small}>{item.where} · {timeAgo(item.when)}</span>
        <AuthorLine author={item.author} />
      </span>
    </button>
  );
}

/** "Anonymous", or the first name (+ course and year if shown) with the verified check. Never anything else. */
function AuthorLine({ author }: { author: PublicAuthor }) {
  switch (author.kind) {
    case 'named':
      return (
        <span className={s.seller}>
          <VerifiedCheck size={12} />
          {[author.name, authorDetail(author)].filter(Boolean).join(' · ')}
        </span>
      );
    case 'anonymous':
      return <span className={s.small}>Anonymous</span>;
  }
}
