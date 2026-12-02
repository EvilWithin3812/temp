import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { AdminRange } from '@circle/shared';
import { ApiError, useApi } from '../../api';
import { qk } from '../queryKeys';
import { DEFAULT_RANGE, type PeopleFilters } from './adminUrl';

/** System numbers come from AWS and the server caches them 5 minutes; asking sooner gains nothing. */
const SYSTEM_STALE_MS = 5 * 60_000;

/** `not_found` is the API's answer to non-admins: final, never worth a retry. */
const retryUnlessNotFound = (failures: number, error: Error) =>
  !(error instanceof ApiError && error.code === 'not_found') && failures < 1;

export function useAdminOverview(range: AdminRange, enabled = true) {
  const api = useApi();
  return useQuery({ queryKey: qk.adminOverview(range), queryFn: () => api.admin.overview(range), enabled, retry: retryUnlessNotFound });
}

/** The accounts list, 50 a page; `fetchNextPage` follows the cursor. Keeps the last list while new filters load. */
export function useAdminPeople(filters: PeopleFilters) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: qk.adminPeople(filters),
    queryFn: ({ pageParam }) => api.admin.people({ ...filters, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    retry: retryUnlessNotFound,
  });
}

export function useAdminActivity(range: AdminRange) {
  const api = useApi();
  return useQuery({ queryKey: qk.adminActivity(range), queryFn: () => api.admin.activity(range), retry: retryUnlessNotFound });
}

export function useAdminSystem() {
  const api = useApi();
  return useQuery({ queryKey: qk.adminSystem, queryFn: () => api.admin.system(), staleTime: SYSTEM_STALE_MS, retry: retryUnlessNotFound });
}

/**
 * Admin access (UI): `checking → allowed | denied`, derived from the first admin request (the
 * default Overview, which the page needs anyway). There is no "am I an admin?" endpoint and no
 * admin list on the phone: the API simply answers `not_found` to everyone else. Any failure
 * counts as denied, so a non-admin sees exactly the app's not-found screen, never a hint.
 * Once allowed it stays allowed while the answer is cached (a later failed refetch doesn't eject).
 */
export type AdminAccess = 'checking' | 'allowed' | 'denied';

export function useAdminAccess(signedIn: boolean): AdminAccess {
  const gate = useAdminOverview(DEFAULT_RANGE, signedIn);
  if (gate.data !== undefined) return 'allowed';
  if (!signedIn || gate.isError) return 'denied';
  return 'checking';
}
