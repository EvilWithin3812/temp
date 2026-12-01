import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { CreateLostItemInput } from '@circle/shared';
import { useApi } from '../../api';
import { useToast } from '../../ui';
import { qk } from '../queryKeys';
import { dmPath } from '../sports/hooks';

/**
 * Lost & Found: the list, one post, its photo, replying ("This is mine" / "I found it", which
 * opens a private DM with the poster) and closing a post. No public replies.
 */

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

export function useLostItems() {
  const api = useApi();
  return useQuery({ queryKey: qk.lost, queryFn: () => api.lostFound.list() });
}

export function useLostItem(itemId: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.lostItem(itemId), queryFn: () => api.lostFound.get(itemId) });
}

/** The photo as an `<img>` URL. Photos never change, so it's fetched once per item. */
export function useLostPhoto(itemId: string, hasPhoto: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: qk.lostPhoto(itemId),
    queryFn: () => api.lostFound.photoUrl(itemId),
    enabled: hasPhoto,
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });
}

function useRefreshLost() {
  const qc = useQueryClient();
  return (itemId?: string) => {
    void qc.invalidateQueries({ queryKey: qk.lost });
    if (itemId) void qc.invalidateQueries({ queryKey: qk.lostItem(itemId) });
    void qc.invalidateQueries({ queryKey: qk.conversations });
  };
}

export function useCreateLostItem() {
  const api = useApi();
  const refresh = useRefreshLost();
  return useMutation({
    mutationFn: ({ input, photo }: { input: CreateLostItemInput; photo?: Blob }) => api.lostFound.create(input, photo),
    onSuccess: () => refresh(),
  });
}

/** Poster: "Got it back" / "Returned to owner". */
export function useResolveLostItem() {
  const api = useApi();
  const refresh = useRefreshLost();
  return useMutation({
    mutationFn: (itemId: string) => api.lostFound.resolve(itemId),
    onSettled: (_data, _err, itemId) => refresh(itemId),
  });
}

/** "This is mine" / "I found it": opens (or reuses) my DM with the poster, then goes there. */
export function useContactPoster() {
  const api = useApi();
  const refresh = useRefreshLost();
  const navigate = useNavigate();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: ({ itemId, answer }: { itemId: string; answer?: string }) => api.lostFound.contact(itemId, answer),
    onSettled: (_data, _err, { itemId }) => refresh(itemId),
  });
  const start = async (itemId: string, answer?: string): Promise<boolean> => {
    try {
      const { conversationId } = await mutation.mutateAsync({ itemId, answer });
      navigate(dmPath(conversationId));
      return true;
    } catch (err) {
      toast(messageOf(err));
      return false;
    }
  };
  return { start, isPending: mutation.isPending };
}
