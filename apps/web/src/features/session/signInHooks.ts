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

export function useRequestEmailCode() {
  const api = useApi();
  return useMutation({ mutationFn: (localPart: string) => api.auth.requestEmailCode(localPart) });
}

export function useVerifyEmailCode() {
  const api = useApi();
  return useMutation({
    mutationFn: ({ localPart, code }: { localPart: string; code: string }) => api.auth.verifyEmailCode(localPart, code),
  });
}
