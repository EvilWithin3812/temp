import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { CreateMatchInput } from '@circle/shared';
import { useApi } from '../../api';
import { useToast } from '../../ui';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';

/**
 * Sports: matches, one game, join requests and the DM with the organizer, removing players,
 * leaving, and Plans. "I'm in" files a join request inside a private DM with the organizer, who
 * accepts or declines it there. Each game's group chat (organizer + accepted players) has its hooks
 * in `features/matchChat`. Works like Rides (`features/rides/hooks`).
 */

export const dmPath = (conversationId: string) => `/messages/${conversationId}`;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

export function useMatches() {
  const api = useApi();
  return useQuery({ queryKey: qk.matches, queryFn: () => api.sports.list() });
}

export function useMatch(matchId: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.match(matchId), queryFn: () => api.sports.get(matchId) });
}

/** Upcoming matches I organize or was accepted into, soonest first (Plans). */
export function useMyMatches() {
  const api = useApi();
  const signedIn = useSessionStatus() === 'signed_in';
  return useQuery({ queryKey: qk.myMatches, queryFn: () => api.sports.mine(), enabled: signedIn });
}

/**
 * Everything a request, a removal, leaving or a new match can change: the lists, the game, Plans,
 * the group chats (members, events) and the DM (banner, Need N).
 */
export function useRefreshSports() {
  const qc = useQueryClient();
  return (conversationId?: string) => {
    void qc.invalidateQueries({ queryKey: qk.matches });
    void qc.invalidateQueries({ queryKey: ['match'] });
    void qc.invalidateQueries({ queryKey: qk.myMatches });
    void qc.invalidateQueries({ queryKey: qk.matchChats });
    void qc.invalidateQueries({ queryKey: ['matchChat'] });
    void qc.invalidateQueries({ queryKey: ['matchChatMessages'] });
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
  const start = async (matchId: string, options: { openDm?: boolean } = {}) => {
    try {
      const { conversationId } = await mutation.mutateAsync(matchId);
      if (options.openDm ?? open) navigate(dmPath(conversationId));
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

/**
 * Leave a game I'm in, before it starts. A player: accepted → left (frees my spot; a full game
 * recruits again). The organizer: the player accepted first becomes the organizer, or with nobody
 * else in it the game is cancelled. Either way it drops from Plans and I lose the group chat.
 * `conversationId` = my DM with the organizer, so its banner refreshes too.
 */
export function useLeaveMatch() {
  const api = useApi();
  const refresh = useRefreshSports();
  return useMutation({
    mutationFn: ({ matchId }: { matchId: string; conversationId?: string | null }) => api.sports.leave(matchId),
    onSettled: (_data, _err, { conversationId }) => refresh(conversationId ?? undefined),
  });
}

/** Organizer: remove an accepted player (accepted → removed, final). Their spot opens up again. */
export function useRemovePlayer() {
  const api = useApi();
  const refresh = useRefreshSports();
  return useMutation({
    mutationFn: (requestId: string) => api.sports.removePlayer(requestId),
    onSettled: () => refresh(),
  });
}
