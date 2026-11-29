import { useEffect, useMemo, useReducer, useState } from 'react';
import type { ConfirmDetailsInput } from '../../api';
import { useConfirmDetails } from '../session/hooks';
import { useRequestEmailCode, useSignInWithMicrosoft, useVerifyEmailCode } from '../session/signInHooks';
import { initialSignIn, resendSecondsLeft, signInReducer, type SignInState } from './signInMachine';

const NETWORK_ERROR = "Couldn't reach Circle. Check your connection and try again.";

/**
 * Drives the sign-in machine: each action dispatches an event, runs the API call, then feeds
 * the result back in. Components only read `state` and call these actions.
 */
export function useSignInFlow(onDone: () => void) {
  const [state, dispatch] = useReducer(signInReducer, initialSignIn);
  const signInWithMicrosoft = useSignInWithMicrosoft();
  const requestEmailCode = useRequestEmailCode();
  const verifyEmailCode = useVerifyEmailCode();
  const confirmDetails = useConfirmDetails();

  const sentAt = 'sentAt' in state ? state.sentAt : null;
  const now = useClock(sentAt !== null);
  const resendIn = sentAt === null ? 0 : resendSecondsLeft(sentAt, Math.max(now, sentAt));

  const sendCode = async (localPart: string, kind: 'SEND' | 'RESEND') => {
    try {
      await requestEmailCode.mutateAsync(localPart);
      dispatch(kind === 'SEND' ? { type: 'CODE_SENT', now: Date.now() } : { type: 'RESEND', now: Date.now() });
    } catch {
      dispatch({ type: 'REQUEST_FAILED', message: NETWORK_ERROR });
    }
  };

  // Stable identities: the picker sheet re-runs its focus effect when onClose changes.
  const simple = useMemo(
    () => ({
      openMicrosoft: () => dispatch({ type: 'OPEN_MICROSOFT' }),
      closePicker: () => dispatch({ type: 'CLOSE_PICKER' }),
      chooseEmail: () => dispatch({ type: 'USE_EMAIL' }),
      back: () => dispatch({ type: 'BACK' }),
    }),
    [],
  );

  return {
    state,
    resendIn,
    ...simple,

    pickAccount: async (account: string) => {
      dispatch({ type: 'PICK_ACCOUNT', account });
      try {
        dispatch({ type: 'MS_RESULT', result: await signInWithMicrosoft.mutateAsync(account) });
      } catch {
        dispatch({ type: 'REQUEST_FAILED', message: NETWORK_ERROR });
      }
    },

    submitEmail: (localPart: string) => {
      const next = signInReducer(state, { type: 'SEND_CODE', localPart });
      dispatch({ type: 'SEND_CODE', localPart });
      if (next.status === 'code_sending') void sendCode(next.localPart, 'SEND');
    },

    resend: () => {
      if (state.status !== 'code_entry' && state.status !== 'code_rejected') return;
      if (resendIn > 0) return;
      void sendCode(state.localPart, 'RESEND');
    },

    verify: async (code: string) => {
      const next = signInReducer(state, { type: 'VERIFY', code });
      if (next.status !== 'code_verifying') return;
      dispatch({ type: 'VERIFY', code });
      try {
        dispatch({ type: 'VERIFY_RESULT', result: await verifyEmailCode.mutateAsync({ localPart: next.localPart, code }) });
      } catch {
        dispatch({ type: 'REQUEST_FAILED', message: NETWORK_ERROR });
      }
    },

    confirm: async (input: ConfirmDetailsInput) => {
      if (state.status !== 'confirm_details') return;
      dispatch({ type: 'CONFIRM' });
      try {
        await confirmDetails.mutateAsync(input);
        dispatch({ type: 'CONFIRMED' });
        onDone();
      } catch {
        dispatch({ type: 'REQUEST_FAILED', message: NETWORK_ERROR });
      }
    },
  };
}

export type SignInFlow = ReturnType<typeof useSignInFlow>;
export type { SignInState };

/** Ticks once a second while `running`, for the resend countdown. */
function useClock(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, [running]);
  return now;
}
