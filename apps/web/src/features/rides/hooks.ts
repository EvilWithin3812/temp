import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { CreateRideInput } from '@circle/shared';
import { useApi } from '../../api';
import { useToast } from '../../ui';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';
import { dmPath } from '../sports/hooks';

/**
 * Rides: the list, one ride, seat requests and Plans. There is no group chat: "Ask for a seat"
 * files a seat request inside a DM with the owner, who accepts or declines it there.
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

/** Everything a seat request or a new ride can change: the lists, the ride, Plans, and the DM (banner, seats). */
export function useRefreshRides() {
  const qc = useQueryClient();
  return (conversationId?: string) => {
    void qc.invalidateQueries({ queryKey: qk.rides });
    void qc.invalidateQueries({ queryKey: ['ride'] });
    void qc.invalidateQueries({ queryKey: qk.myRides });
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
 * owner (unless I'm already in it). Failures (e.g. the ride just filled up) show as a toast.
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
  const start = async (rideId: string) => {
    try {
      const { conversationId } = await mutation.mutateAsync(rideId);
      if (openDm) navigate(dmPath(conversationId));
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
 * Rider: leave a ride I was accepted into, before it departs (accepted → left). Frees my seat (a
 * full ride opens again) and drops it from Plans. `conversationId` = my DM with the owner, so its
 * banner and seat strip refresh too.
 */
export function useLeaveRide() {
  const api = useApi();
  const refresh = useRefreshRides();
  return useMutation({
    mutationFn: ({ rideId }: { rideId: string; conversationId?: string | null }) => api.rides.leave(rideId),
    onSettled: (_data, _err, { conversationId }) => refresh(conversationId ?? undefined),
  });
}
