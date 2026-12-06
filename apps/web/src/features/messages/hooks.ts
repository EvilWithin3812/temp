import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Conversation, DmMessage } from '@circle/shared';
import { ApiError, useApi } from '../../api';
import { useToast } from '../../ui';
import { LIVE_QUERY } from '../../lib/live';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';

/** How often an open DM checks for the other side's replies (polling until sockets exist). */
export const DM_POLL_MS = 4000;

const isNotFound = (err: unknown) => err instanceof ApiError && err.code === 'not_found';
/** A missing conversation won't appear on retry: show the empty state straight away. */
const retryUnlessNotFound = (failures: number, err: unknown) => !isNotFound(err) && failures < 1;

/** My DMs (Buy & Sell, Sports and Rides), most recently active first. */
export function useConversations() {
  const api = useApi();
  const signedIn = useSessionStatus() === 'signed_in';
  return useQuery({ queryKey: qk.conversations, queryFn: () => api.messages.list(), enabled: signedIn, ...LIVE_QUERY });
}

/**
 * What of a conversation can change while it's open: a listing's SOLD, a match's request and Need N,
 * a ride's request, seats and whether I can still write.
 */
const subjectKey = (c: Conversation | undefined) => (c ? JSON.stringify([c.subject, c.canReply]) : undefined);

/**
 * One DM, polled while open like its messages, so a player / rider sees "You're in" (and the new
 * Need N / seats left) as soon as the organizer / owner accepts. When the subject changes, the lists that show it refresh too.
 */
export function useConversation(conversationId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.conversation(conversationId),
    queryFn: async () => {
      const before = subjectKey(qc.getQueryData<Conversation>(qk.conversation(conversationId)));
      const c = await api.messages.get(conversationId);
      if (before !== undefined && before !== subjectKey(c)) {
        void qc.invalidateQueries({ queryKey: qk.matches });
        void qc.invalidateQueries({ queryKey: ['match'] });
        void qc.invalidateQueries({ queryKey: qk.myMatches });
        void qc.invalidateQueries({ queryKey: qk.matchChats }); // accepted: a new game group chat in Messages
        void qc.invalidateQueries({ queryKey: qk.rides });
        void qc.invalidateQueries({ queryKey: ['ride'] });
        void qc.invalidateQueries({ queryKey: qk.myRides });
        void qc.invalidateQueries({ queryKey: qk.rideChats }); // accepted: a new group chat in Messages
        void qc.invalidateQueries({ queryKey: qk.conversations });
      }
      return c;
    },
    refetchInterval: (query) => (query.state.status === 'error' ? false : DM_POLL_MS),
    retry: retryUnlessNotFound,
  });
}

/**
 * Messages of an open DM, refetched every few seconds so replies appear. Reading marks the
 * conversation read, so the list is refreshed whenever the message count changes.
 */
export function useDmMessages(conversationId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.dmMessages(conversationId),
    queryFn: async () => {
      const before = qc.getQueryData<DmMessage[]>(qk.dmMessages(conversationId))?.length;
      const messages = await api.messages.messages(conversationId);
      qc.setQueryData<Conversation[]>(qk.conversations, (list) =>
        list?.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c)),
      );
      if (before !== messages.length) void qc.invalidateQueries({ queryKey: qk.conversations });
      return messages;
    },
    refetchInterval: (query) => (query.state.status === 'error' ? false : DM_POLL_MS),
    retry: retryUnlessNotFound,
  });
}

export function useSendDm(conversationId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.messages.send(conversationId, text),
    onSuccess: (msg) => {
      qc.setQueryData<DmMessage[]>(qk.dmMessages(conversationId), (list) => [...(list ?? []), msg]);
      void qc.invalidateQueries({ queryKey: qk.conversations });
    },
  });
}

/**
 * Delete a chat for me (decision 44): it leaves my list at once, then a toast offers Undo. The other
 * person keeps everything; the chat comes back if they write again.
 */
export function useHideConversation() {
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const restore = useMutation({
    mutationFn: (conversationId: string) => api.messages.restore(conversationId),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.conversations }),
  });
  return useMutation({
    mutationFn: (conversationId: string) => api.messages.hide(conversationId),
    onMutate: async (conversationId) => {
      await qc.cancelQueries({ queryKey: qk.conversations });
      const before = qc.getQueryData<Conversation[]>(qk.conversations);
      qc.setQueryData<Conversation[]>(qk.conversations, (list) => list?.filter((c) => c.id !== conversationId));
      return { before };
    },
    onError: (err, _id, ctx) => {
      if (ctx?.before) qc.setQueryData(qk.conversations, ctx.before);
      toast(err instanceof ApiError && err.code === 'conflict' ? err.message : "Couldn't delete the chat. Try again.");
    },
    onSuccess: (_data, conversationId) => toast('Chat deleted', { label: 'Undo', onClick: () => restore.mutate(conversationId) }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.conversations }),
  });
}
