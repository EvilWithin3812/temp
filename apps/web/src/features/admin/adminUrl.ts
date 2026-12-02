import { accountKind, adminRange, type AccountKind, type AdminPeopleQuery, type AdminRange } from '@circle/shared';

/**
 * Everything the admin page shows is addressed by its URL: the tab is the path (`/admin`,
 * `/admin/people` …), the range and the People filters are query params. Reloads and the back
 * button keep the view; nothing lives in component state.
 */

export const ADMIN_TABS = [
  { value: 'overview', label: 'Overview', path: '/admin' },
  { value: 'people', label: 'People', path: '/admin/people' },
  { value: 'activity', label: 'Activity', path: '/admin/activity' },
  { value: 'system', label: 'System', path: '/admin/system' },
] as const;
export type AdminTab = (typeof ADMIN_TABS)[number]['value'];

/** The tab for the part of the path after `/admin/` (`''` = Overview); null for anything else. */
export function parseAdminTab(rest: string | undefined): AdminTab | null {
  const segment = (rest ?? '').replace(/\/+$/, '');
  if (segment === '') return 'overview';
  return ADMIN_TABS.find((t) => t.value === segment && t.value !== 'overview')?.value ?? null;
}

export const DEFAULT_RANGE: AdminRange = '7d';
export const RANGE_OPTIONS: ReadonlyArray<{ value: AdminRange; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '6m', label: '6m' },
  { value: 'all', label: 'All' },
];

export function parseRange(params: URLSearchParams): AdminRange {
  const r = adminRange.safeParse(params.get('range'));
  return r.success ? r.data : DEFAULT_RANGE;
}

/** People filters (the accounts-list query without its cursor). */
export type PeopleFilters = Omit<AdminPeopleQuery, 'cursor'>;

export function parsePeopleFilters(params: URLSearchParams): PeopleFilters {
  const filters: PeopleFilters = {};
  const q = params.get('q')?.trim().slice(0, 60);
  if (q) filters.q = q;
  const kind = accountKind.safeParse(params.get('kind'));
  if (kind.success) filters.kind = kind.data;
  const course = params.get('course')?.slice(0, 60);
  if (course) filters.course = course;
  const batch = Number(params.get('batch'));
  if (params.get('batch') && Number.isInteger(batch)) filters.batch = batch;
  return filters;
}

/** The query string for People filters (empty values dropped). */
export function peopleParams(filters: PeopleFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.course) params.set('course', filters.course);
  if (filters.batch !== undefined) params.set('batch', String(filters.batch));
  return params;
}

/** Where a tab lives; Overview and Activity keep the chosen range when switching between them. */
export function tabHref(tab: AdminTab, range: AdminRange): string {
  const path = ADMIN_TABS.find((t) => t.value === tab)!.path;
  const keepsRange = (tab === 'overview' || tab === 'activity') && range !== DEFAULT_RANGE;
  return keepsRange ? `${path}?range=${range}` : path;
}

export type KindFilter = AccountKind | 'all';
