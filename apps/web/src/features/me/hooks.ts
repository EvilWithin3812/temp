import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Visibility } from '@circle/shared';
import { useApi } from '../../api';
import { qk } from '../queryKeys';

export function useUpdateVisibility() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Visibility>) => api.me.updateVisibility(patch),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

export function useMyPosts() {
  const api = useApi();
  return useQuery({ queryKey: qk.myPosts, queryFn: () => api.feed.mine() });
}

export function useSavedPosts() {
  const api = useApi();
  return useQuery({ queryKey: qk.savedPosts, queryFn: () => api.feed.saved() });
}
