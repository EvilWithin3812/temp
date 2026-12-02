import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { CreateRideInput } from '@circle/shared';
import { useApi } from '../../api';
import { useToast } from '../../ui';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';
import { dmPath } from '../sports/hooks';

/**
 * Rides: the list, one ride, seat requests, removing riders, leaving, and Plans. "Ask for a seat"
 * files a seat request inside a private DM with the host, who accepts or declines it there. Each
 * ride's group chat (host + accepted riders) has its hooks in `features/rideChat`.
 */

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

export function useRides() {
  const api = useApi();
  return useQuery({ queryKey: qk.rides, queryFn: () => api.rides.list() });
}

export function useRide(rideId: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.ride(rideId), queryFn: () => api.rides.get(rideId) });
}

/** Upcoming rides I own or was accepted into, soonest first (Plans). */
export function useMyRides() {
  const api = useApi();
  const signedIn = useSessionStatus() === 'signed_in';
  return useQuery({ queryKey: qk.myRides, queryFn: () => api.rides.mine(), enabled: signedIn });
}

/**
 * Everything a seat request, a removal, leaving or a new ride can change: the lists, the ride,
 * Plans, the group chats (members, events) and the DM (banner, seats).
 */
export function useRefreshRides() {
  const qc = useQueryClient();
  return (conversationId?: string) => {
    void qc.invalidateQueries({ queryKey: qk.rides });
    void qc.invalidateQueries({ queryKey: ['ride'] });
    void qc.invalidateQueries({ queryKey: qk.myRides });
    void qc.invalidateQueries({ queryKey: qk.rideChats });
    void qc.invalidateQueries({ queryKey: ['rideChat'] });
    void qc.invalidateQueries({ queryKey: ['rideChatMessages'] });
    void qc.invalidateQueries({ queryKey: qk.conversations });
    if (conversationId) {
      void qc.invalidateQueries({ queryKey: qk.conversation(conversationId) });
      void qc.invalidateQueries({ queryKey: qk.dmMessages(conversationId) });
    }
  };
}

export function useCreateRide() {
  const api = useApi();
  const refresh = useRefreshRides();
  return useMutation({
    mutationFn: (input: CreateRideInput) => api.rides.create(input),
    onSuccess: () => refresh(),
  });
}

/**
 * "Ask for a seat" (also "Ask again" in the DM): files a seat request and opens the DM with the
 * host (unless I'm already in it; `start(id, { openDm })` overrides the default per call).
 * Failures (e.g. the ride just filled up, or the host removed me) show as a toast.
 */
export function useRequestSeat({ openDm = true }: { openDm?: boolean } = {}) {
  const api = useApi();
  const refresh = useRefreshRides();
  const navigate = useNavigate();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: (rideId: string) => api.rides.requestSeat(rideId),
    onSuccess: ({ conversationId }) => refresh(conversationId),
    onError: () => refresh(),
  });
  const start = async (rideId: string, options: { openDm?: boolean } = {}) => {
    try {
      const { conversationId } = await mutation.mutateAsync(rideId);
      if (options.openDm ?? openDm) navigate(dmPath(conversationId));
    } catch (err) {
      toast(messageOf(err));
    }
  };
  return { start, pendingId: mutation.isPending ? mutation.variables : undefined };
}

/** Owner, in the DM: accept (takes a seat) or decline the rider's request. */
export function useDecideSeat(conversationId: string) {
  const api = useApi();
  const refresh = useRefreshRides();
  return useMutation({
    mutationFn: ({ requestId, decision }: { requestId: string; decision: 'accept' | 'decline' }) =>
      api.rides.decideRequest(requestId, decision),
    onSettled: () => refresh(conversationId),
  });
}

/** Rider, in the DM: take back a request the owner hasn't answered. */
export function useWithdrawSeat(conversationId: string) {
  const api = useApi();
  const refresh = useRefreshRides();
  return useMutation({
    mutationFn: (requestId: string) => api.rides.withdrawRequest(requestId),
    onSettled: () => refresh(conversationId),
  });
}

/**
 * Leave a ride I'm in, before it departs. A rider: accepted → left (frees my seat; a full ride opens
 * again). The host: the rider accepted first becomes the host, or with nobody else in it the ride
 * is cancelled. Either way it drops from Plans and I lose the group chat. `conversationId` = my DM
 * with the host, so its banner and seat strip refresh too.
 */
export function useLeaveRide() {
  const api = useApi();
  const refresh = useRefreshRides();
  return useMutation({
    mutationFn: ({ rideId }: { rideId: string; conversationId?: string | null }) => api.rides.leave(rideId),
    onSettled: (_data, _err, { conversationId }) => refresh(conversationId ?? undefined),
  });
}

/** Host: remove an accepted rider (accepted → removed, final). Their seat opens up again. */
export function useRemoveRider() {
  const api = useApi();
  const refresh = useRefreshRides();
  return useMutation({
    mutationFn: (requestId: string) => api.rides.removeRider(requestId),
    onSettled: () => refresh(),
  });
}
