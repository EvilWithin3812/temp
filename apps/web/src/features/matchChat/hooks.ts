import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MatchChat, MatchChatMessage } from '@circle/shared';
import { ApiError, useApi } from '../../api';
import { DM_POLL_MS } from '../messages/hooks';
import { LIVE_QUERY } from '../../lib/live';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';

/**
 * A game's group chat (sports module): the organizer and accepted players. Polled while open, like
 * a DM, so new messages and events (joined, left, removed, new organizer) show up without a reload.
 * The twin of `features/rideChat/hooks`.
 */

const isNotFound = (err: unknown) => err instanceof ApiError && err.code === 'not_found';
/** Not a member (any more), or the game was cancelled: retrying won't help. */
const retryUnlessNotFound = (failures: number, err: unknown) => !isNotFound(err) && failures < 1;

/** Game group chats I'm in, latest activity first (Plans → Messages, merged with the DMs). */
export function useMatchChats() {
  const api = useApi();
  const signedIn = useSessionStatus() === 'signed_in';
  return useQuery({ queryKey: qk.matchChats, queryFn: () => api.sports.chats(), enabled: signedIn, ...LIVE_QUERY });
}

/**
 * Members only change when someone joins, leaves, is removed or the organizer changes: then the
 * game, Plans and the lists that show it refresh too.
 */
const membersKey = (c: MatchChat | undefined) => (c ? JSON.stringify([c.members, c.amOrganizer, c.match.status, c.canSend]) : undefined);

export function useMatchChat(matchId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.matchChat(matchId),
    queryFn: async () => {
      const before = membersKey(qc.getQueryData<MatchChat>(qk.matchChat(matchId)));
      const chat = await api.sports.chat(matchId);
      if (before !== undefined && before !== membersKey(chat)) {
        void qc.invalidateQueries({ queryKey: qk.matches });
        void qc.invalidateQueries({ queryKey: qk.match(matchId) });
        void qc.invalidateQueries({ queryKey: qk.myMatches });
      }
      return chat;
    },
    refetchInterval: (query) => (query.state.status === 'error' ? false : DM_POLL_MS),
    retry: retryUnlessNotFound,
  });
}

/** Messages and events, oldest first. Reading marks the chat read, so the list badge clears. */
export function useMatchChatMessages(matchId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.matchChatMessages(matchId),
    queryFn: async () => {
      const before = qc.getQueryData<MatchChatMessage[]>(qk.matchChatMessages(matchId))?.length;
      const messages = await api.sports.chatMessages(matchId);
      qc.setQueryData<MatchChat[]>(qk.matchChats, (list) => list?.map((c) => (c.matchId === matchId ? { ...c, unread: 0 } : c)));
      if (before !== messages.length) void qc.invalidateQueries({ queryKey: qk.matchChats });
      return messages;
    },
    refetchInterval: (query) => (query.state.status === 'error' ? false : DM_POLL_MS),
    retry: retryUnlessNotFound,
  });
}

export function useSendMatchChat(matchId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.sports.sendChat(matchId, text),
    onSuccess: (msg) => {
      qc.setQueryData<MatchChatMessage[]>(qk.matchChatMessages(matchId), (list) => [...(list ?? []), msg]);
      void qc.invalidateQueries({ queryKey: qk.matchChats });
    },
  });
}
