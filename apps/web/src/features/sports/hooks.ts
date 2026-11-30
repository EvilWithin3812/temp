import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { CreateMatchInput } from '@circle/shared';
import { useApi } from '../../api';
import { useToast } from '../../ui';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';

/**
 * Sports: matches, join requests and the DM with the organizer. There is no group chat: "I'm in"
 * files a join request inside a DM, where the organizer accepts or declines it.
 */

export const dmPath = (conversationId: string) => `/messages/${conversationId}`;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

export function useMatches() {
  const api = useApi();
  return useQuery({ queryKey: qk.matches, queryFn: () => api.sports.list() });
}

/** Upcoming matches I organize or was accepted into, soonest first (Plans). */
export function useMyMatches() {
  const api = useApi();
  const signedIn = useSessionStatus() === 'signed_in';
  return useQuery({ queryKey: qk.myMatches, queryFn: () => api.sports.mine(), enabled: signedIn });
}

/** Everything a request or a new match can change: the lists, Plans, and the DM (banner, Need N). */
export function useRefreshSports() {
  const qc = useQueryClient();
  return (conversationId?: string) => {
    void qc.invalidateQueries({ queryKey: qk.matches });
    void qc.invalidateQueries({ queryKey: qk.myMatches });
    void qc.invalidateQueries({ queryKey: qk.conversations });
    if (conversationId) {
      void qc.invalidateQueries({ queryKey: qk.conversation(conversationId) });
      void qc.invalidateQueries({ queryKey: qk.dmMessages(conversationId) });
    }
  };
}

export function useCreateMatch() {
  const api = useApi();
  const refresh = useRefreshSports();
  return useMutation({
    mutationFn: (input: CreateMatchInput) => api.sports.create(input),
    onSuccess: () => refresh(),
  });
}

/**
 * A mutation that ends in my DM with the organizer, opened right away (unless I'm already in it).
 * Failures (e.g. the match just filled up) show as a toast.
 */
function useOpenOrganizerDm(mutationFn: (matchId: string) => Promise<{ conversationId: string }>, open: boolean) {
  const refresh = useRefreshSports();
  const navigate = useNavigate();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn,
    onSuccess: ({ conversationId }) => refresh(conversationId),
    onError: () => refresh(),
  });
  const start = async (matchId: string) => {
    try {
      const { conversationId } = await mutation.mutateAsync(matchId);
      if (open) navigate(dmPath(conversationId));
    } catch (err) {
      toast(messageOf(err));
    }
  };
  return { start, pendingId: mutation.isPending ? mutation.variables : undefined };
}

/** "I'm in" / "Ask again": files a join request and opens the DM with the organizer. */
export function useRequestToJoin({ openDm = true }: { openDm?: boolean } = {}) {
  const api = useApi();
  return useOpenOrganizerDm((matchId) => api.sports.requestToJoin(matchId), openDm);
}

/** "Message": opens the DM with the organizer without asking to join (e.g. the match is full). */
export function useMessageOrganizer() {
  const api = useApi();
  return useOpenOrganizerDm((matchId) => api.sports.messageOrganizer(matchId), true);
}

/** Organizer, in the DM: accept (fills a spot) or decline the player's request. */
export function useDecideRequest(conversationId: string) {
  const api = useApi();
  const refresh = useRefreshSports();
  return useMutation({
    mutationFn: ({ requestId, decision }: { requestId: string; decision: 'accept' | 'decline' }) =>
      api.sports.decideRequest(requestId, decision),
    onSettled: () => refresh(conversationId),
  });
}

/** Player, in the DM: take back a request the organizer hasn't answered. */
export function useWithdrawRequest(conversationId: string) {
  const api = useApi();
  const refresh = useRefreshSports();
  return useMutation({
    mutationFn: (requestId: string) => api.sports.withdrawRequest(requestId),
    onSettled: () => refresh(conversationId),
  });
}
