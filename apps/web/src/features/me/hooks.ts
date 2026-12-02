import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationSettings, VisibilityPatch } from '@circle/shared';
import { useApi } from '../../api';
import { qk } from '../queryKeys';

export function useUpdateVisibility() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: VisibilityPatch) => api.me.updateVisibility(patch),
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

export function useNotificationSettings() {
  const api = useApi();
  return useQuery({ queryKey: qk.notificationSettings, queryFn: () => api.me.notificationSettings() });
}

/**
 * Flips switches at once (optimistic); the server's reply replaces them. On failure the switches
 * go back to where they were (the caller shows a toast).
 */
export function useUpdateNotificationSettings() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<NotificationSettings>) => api.me.updateNotificationSettings(patch),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: qk.notificationSettings });
      const before = qc.getQueryData<NotificationSettings>(qk.notificationSettings);
      if (before) qc.setQueryData<NotificationSettings>(qk.notificationSettings, { ...before, ...patch });
      return { before };
    },
    onError: (_err, _patch, context) => {
      if (context?.before) qc.setQueryData(qk.notificationSettings, context.before);
    },
    onSuccess: (settings) => qc.setQueryData(qk.notificationSettings, settings),
  });
}
