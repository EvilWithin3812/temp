import { useMutation, useQuery } from '@tanstack/react-query';
import { useApi } from '../../api';
import { qk } from '../queryKeys';

/**
 * Sign-in calls. They don't touch the session cache: the account only becomes active after
 * "Check your details." (`useConfirmDetails` in ./hooks), which writes `me`.
 */

/** How "Continue with Microsoft" works: a redirect to the API, or the mock's simulated picker. */
export function useMicrosoftSignIn() {
  return useApi().auth.microsoft;
}

/** Simulated picker only: checks the picked account. */
export function usePickMicrosoftAccount() {
  const { microsoft } = useApi().auth;
  return useMutation({
    mutationFn: (account: string) => {
      if (microsoft.kind !== 'simulated') throw new Error('Microsoft sign-in is a redirect here');
      return microsoft.pick(account);
    },
  });
}

/** Signed in with Microsoft but details not confirmed yet (e.g. right after the redirect back). Never cached. */
export function usePendingDetails() {
  const api = useApi();
  return useQuery({ queryKey: qk.pendingDetails, queryFn: () => api.auth.getPendingDetails(), staleTime: 0, gcTime: 0 });
}
