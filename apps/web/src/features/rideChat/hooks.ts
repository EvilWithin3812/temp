import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RideChat, RideChatMessage } from '@circle/shared';
import { ApiError, useApi } from '../../api';
import { DM_POLL_MS } from '../messages/hooks';
import { LIVE_QUERY } from '../../lib/live';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';

/**
 * A ride's group chat (rides module): the host and accepted riders. Polled while open, like a DM,
 * so new messages and events (joined, left, removed, new host) show up without a reload.
 */

const isNotFound = (err: unknown) => err instanceof ApiError && err.code === 'not_found';
/** Not a member (any more), or the ride was cancelled: retrying won't help. */
const retryUnlessNotFound = (failures: number, err: unknown) => !isNotFound(err) && failures < 1;

/** Group chats I'm in, latest activity first (Plans → Messages, merged with the DMs). */
export function useRideChats() {
  const api = useApi();
  const signedIn = useSessionStatus() === 'signed_in';
  return useQuery({ queryKey: qk.rideChats, queryFn: () => api.rides.chats(), enabled: signedIn, ...LIVE_QUERY });
}

/**
 * Members only changes when someone joins, leaves, is removed or the host changes: then the ride,
 * Plans and the lists that show it refresh too.
 */
const membersKey = (c: RideChat | undefined) => (c ? JSON.stringify([c.members, c.amHost, c.ride.status, c.canSend]) : undefined);

export function useRideChat(rideId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.rideChat(rideId),
    queryFn: async () => {
      const before = membersKey(qc.getQueryData<RideChat>(qk.rideChat(rideId)));
      const chat = await api.rides.chat(rideId);
      if (before !== undefined && before !== membersKey(chat)) {
        void qc.invalidateQueries({ queryKey: qk.rides });
        void qc.invalidateQueries({ queryKey: qk.ride(rideId) });
        void qc.invalidateQueries({ queryKey: qk.myRides });
      }
      return chat;
    },
    refetchInterval: (query) => (query.state.status === 'error' ? false : DM_POLL_MS),
    retry: retryUnlessNotFound,
  });
}

/** Messages and events, oldest first. Reading marks the chat read, so the list badge clears. */
export function useRideChatMessages(rideId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.rideChatMessages(rideId),
    queryFn: async () => {
      const before = qc.getQueryData<RideChatMessage[]>(qk.rideChatMessages(rideId))?.length;
      const messages = await api.rides.chatMessages(rideId);
      qc.setQueryData<RideChat[]>(qk.rideChats, (list) => list?.map((c) => (c.rideId === rideId ? { ...c, unread: 0 } : c)));
      if (before !== messages.length) void qc.invalidateQueries({ queryKey: qk.rideChats });
      return messages;
    },
    refetchInterval: (query) => (query.state.status === 'error' ? false : DM_POLL_MS),
    retry: retryUnlessNotFound,
  });
}

export function useSendRideChat(rideId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.rides.sendChat(rideId, text),
    onSuccess: (msg) => {
      qc.setQueryData<RideChatMessage[]>(qk.rideChatMessages(rideId), (list) => [...(list ?? []), msg]);
      void qc.invalidateQueries({ queryKey: qk.rideChats });
    },
  });
}
