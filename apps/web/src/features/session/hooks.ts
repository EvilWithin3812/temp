import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi, type ConfirmDetailsInput } from '../../api';
import { qk } from '../queryKeys';

/** App session: `loading | signed_out | signed_in`, derived from GET me. */
export type SessionStatus = 'loading' | 'signed_out' | 'signed_in';

export function useMe() {
  const api = useApi();
  return useQuery({ queryKey: qk.me, queryFn: () => api.auth.getMe(), staleTime: Infinity });
}

export function useSessionStatus(): SessionStatus {
  const { data, isPending } = useMe();
  if (isPending) return 'loading';
  return data ? 'signed_in' : 'signed_out';
}

export function useConfirmDetails() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmDetailsInput) => api.auth.confirmDetails(input),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

export function useSignOut() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.auth.signOut(),
    onSuccess: () => {
      qc.clear();
      qc.setQueryData(qk.me, null);
    },
  });
}
