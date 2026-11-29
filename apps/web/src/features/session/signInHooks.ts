import { useMutation } from '@tanstack/react-query';
import { useApi } from '../../api';

/**
 * Sign-in calls. They don't touch the session cache: the account only becomes active after
 * "Check your details." (`useConfirmDetails` in ./hooks), which writes `me`.
 */
export function useSignInWithMicrosoft() {
  const api = useApi();
  return useMutation({ mutationFn: (account: string) => api.auth.signInWithMicrosoft(account) });
}
