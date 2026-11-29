import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChatMessage } from '@circle/shared';
import { useApi } from '../../api';
import { qk } from '../queryKeys';
import { useSessionStatus } from '../session/hooks';

export function usePlans() {
  const api = useApi();
  const signedIn = useSessionStatus() === 'signed_in';
  return useQuery({ queryKey: qk.plans, queryFn: () => api.plans.list(), enabled: signedIn });
}

export function usePlan(planId: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.plan(planId), queryFn: () => api.plans.get(planId) });
}

export function useMessages(planId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.messages(planId),
    queryFn: async () => {
      const messages = await api.plans.messages(planId);
      void qc.invalidateQueries({ queryKey: qk.plans }); // opening the chat clears unread
      return messages;
    },
  });
}

export function useSendMessage(planId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.plans.send(planId, text),
    onSuccess: (msg) => qc.setQueryData<ChatMessage[]>(qk.messages(planId), (list) => [...(list ?? []), msg]),
  });
}

export function useSetMuted() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, muted }: { planId: string; muted: boolean }) => api.plans.setMuted(planId, muted),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.plans }),
  });
}

export function useLeavePlan() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (planId: string) => api.plans.leave(planId),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.plans }),
  });
}

export function useCancelPlan() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (planId: string) => api.plans.cancel(planId),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.plans }),
  });
}
