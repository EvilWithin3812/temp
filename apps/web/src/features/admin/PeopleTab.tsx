import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { AdminPeople, AdminUser } from '@circle/shared';
import { ActionList, Avatar, Button, Card, Chip, ChipGroup, Icon, Sheet } from '../../ui';
import { dayMonth, relativeDay } from '../../lib/istDate';
import { parsePeopleFilters, peopleParams, type KindFilter, type PeopleFilters } from './adminUrl';
import { count, ordinal, percent } from './figures';
import { useAdminPeople } from './hooks';
import { LoadError, Meter, Panel, Skeleton } from './parts';
import s from './Admin.module.css';

/** Typing settles this long before the search goes into the URL (and the request). */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * Accounts and people counts. Only identity fields: name, enrollment, course, year, joined and
 * last-seen dates (never times). Nothing about what anyone posted, and no export.
 */
export function PeopleTab() {
  const [params, setParams] = useSearchParams();
  const filters = parsePeopleFilters(params);
  const people = useAdminPeople(filters);
  const setFilters = (next: PeopleFilters) => setParams(peopleParams(next), { replace: true });

  const pages = people.data?.pages;
  const first = pages?.[0];
  const users = pages?.flatMap((p) => p.users) ?? [];

  return (
    <div className={s.body}>
      <SearchBox value={filters.q ?? ''} onSearch={(q) => setFilters({ ...filters, q: q || undefined })} />
      <Filters counts={first?.counts} filters={filters} onChange={setFilters} />
      {people.isPending ? <Skeleton cards={2} />
        : people.isError && !first ? <LoadError onRetry={() => void people.refetch()} />
        : first && (
          <>
            <Card flush as="section" aria-label="Accounts">
              {users.length === 0 ? <p className={s.empty} style={{ padding: 16 }}>No one matches.</p> : (
                <ul className={s.people}>{users.map((u, i) => <PersonRow key={`${u.enrollment ?? u.name}-${i}`} user={u} />)}</ul>
              )}
            </Card>
            <div className={s.more}>
              <span>Showing {count(users.length)} of {count(first.matching)}</span>
              {people.hasNextPage && (
                <Button variant="secondary" size="sm" disabled={people.isFetchingNextPage} onClick={() => void people.fetchNextPage()}>
                  Load more
                </Button>
              )}
            </div>
            <Returning returning={first.returning} />
          </>
        )}
    </div>
  );
}

/** Search by name or enrollment; the URL (`?q=`) follows once typing settles. */
function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  const next = text.trim();
  // The latest callback, without restarting the timer on every render.
  const onSearchRef = useRef(onSearch);
  useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);
  useEffect(() => {
    if (next === value) return;
    const timer = setTimeout(() => onSearchRef.current(next), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [next, value]);
  return (
    <label className={s.search}>
      <Icon name="search" size={18} />
      <input
        className={s.searchInput}
        type="search"
        aria-label="Search people"
        placeholder="Name or enrollment"
        maxLength={60}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </label>
  );
}

const KIND_LABELS: Record<KindFilter, string> = { all: 'All', student: 'Students', staff: 'Staff & faculty' };

/** All · Students · Staff & faculty, then Course ⌄ and Batch ⌄ (each opens a picker), with counts. */
function Filters({ counts, filters, onChange }: { counts?: AdminPeople['counts']; filters: PeopleFilters; onChange: (f: PeopleFilters) => void }) {
  const [picker, setPicker] = useState<'course' | 'batch' | null>(null);
  const kindCount = (k: KindFilter) => (k === 'all' ? counts?.total : counts?.byKind.find((b) => b.kind === k)?.n ?? (counts ? 0 : undefined));
  const kindOptions = (['all', 'student', 'staff'] as const).map((k) => {
    const n = kindCount(k);
    return { value: k, label: n === undefined ? KIND_LABELS[k] : `${KIND_LABELS[k]} ${count(n)}` };
  });
  const close = () => setPicker(null);
  return (
    <div className={s.filters}>
      <ChipGroup<KindFilter>
        label="Kind of account"
        options={kindOptions}
        value={filters.kind ?? 'all'}
        onChange={(k) => onChange({ ...filters, kind: k === 'all' ? undefined : k })}
      />
      <Chip selected={filters.course !== undefined} onClick={() => setPicker('course')}>
        {filters.course ?? 'Course'} <Icon name="chevronDown" size={14} strokeWidth={2} />
      </Chip>
      <Chip selected={filters.batch !== undefined} onClick={() => setPicker('batch')}>
        {filters.batch ?? 'Batch'} <Icon name="chevronDown" size={14} strokeWidth={2} />
      </Chip>
      <Sheet open={picker === 'course'} title="Course" showTitle onClose={close}>
        <ActionList
          items={[
            { key: '', label: 'Any course', selected: filters.course === undefined, onSelect: () => { onChange({ ...filters, course: undefined }); close(); } },
            ...(counts?.byCourse ?? []).map((c) => ({
              key: c.course, label: c.course, hint: count(c.n), selected: filters.course === c.course,
              onSelect: () => { onChange({ ...filters, course: c.course }); close(); },
            })),
          ]}
        />
      </Sheet>
      <Sheet open={picker === 'batch'} title="Batch" showTitle onClose={close}>
        <ActionList
          items={[
            { key: '', label: 'Any batch', selected: filters.batch === undefined, onSelect: () => { onChange({ ...filters, batch: undefined }); close(); } },
            ...(counts?.byBatch ?? []).map((b) => ({
              key: String(b.batch), label: String(b.batch), hint: count(b.n), selected: filters.batch === b.batch,
              onSelect: () => { onChange({ ...filters, batch: b.batch }); close(); },
            })),
          ]}
        />
      </Sheet>
    </div>
  );
}

/** "E23BBAU0107 · BBA (Hons) · 4th yr", or "Staff & faculty". */
function personMeta(u: AdminUser): string {
  const parts = u.kind === 'staff'
    ? ['Staff & faculty']
    : [u.enrollment, u.course, u.year === null ? null : `${ordinal(u.year)} yr`];
  if (u.status !== 'active') parts.push(u.status);
  return parts.filter(Boolean).join(' · ');
}

/** One account. Dates only ("Joined 2 Dec", "Seen today"): never a time of day. */
function PersonRow({ user }: { user: AdminUser }) {
  return (
    <li className={s.person}>
      <Avatar name={user.name} size={36} />
      <div className={s.personText}>
        <span className={s.personName}>{user.name}</span>
        <span className={s.personMeta}>{personMeta(user)}</span>
      </div>
      <div className={s.personDates}>
        <span>Joined {dayMonth(user.joinedOn)}</span>
        <span>{user.lastSeenOn ? `Seen ${relativeDay(user.lastSeenOn)}` : 'Not seen yet'}</span>
      </div>
    </li>
  );
}

/** Of last week's sign-ups (7–14 days ago), how many came back this week. */
function Returning({ returning }: { returning: AdminPeople['returning'] }) {
  const pct = percent(returning.returned, returning.cohort);
  return (
    <Panel title="Returning users" note={returning.cohort > 0 ? `${count(returning.returned)} of ${count(returning.cohort)}` : undefined}>
      {returning.cohort === 0 ? <p className={s.empty}>No sign-ups last week to compare with yet.</p> : (
        <>
          <Meter label="Returning users" pct={pct} />
          <p className={s.empty}>{pct}% of last week's sign-ups came back</p>
        </>
      )}
    </Panel>
  );
}
