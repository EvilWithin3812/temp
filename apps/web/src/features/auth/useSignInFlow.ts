import { useEffect, useMemo, useReducer } from 'react';
import type { SignInError } from '@circle/shared';
import type { ConfirmDetailsInput } from '../../api';
import { navigateAway } from '../../lib/browser';
import { useConfirmDetails } from '../session/hooks';
import { useMicrosoftSignIn, usePendingDetails, usePickMicrosoftAccount } from '../session/signInHooks';
import { initSignIn, signInReducer, type SignInState } from './signInMachine';

const NETWORK_ERROR = "Couldn't reach Circle. Check your connection and try again.";

/**
 * Drives the sign-in machine: each action dispatches an event, runs the API call, then feeds
 * the result back in. Components only read `state` and call these actions.
 * `notice` is the reason the last Microsoft sign-in failed (from `?error=`), shown on welcome.
 */
export function useSignInFlow(onDone: () => void, notice?: SignInError) {
  const [state, dispatch] = useReducer(signInReducer, notice, initSignIn);
  const microsoft = useMicrosoftSignIn();
  const pickAccount = usePickMicrosoftAccount();
  const pending = usePendingDetails();
  const confirmDetails = useConfirmDetails();

  // Back from Microsoft with a new account: go straight to "Check your details."
  const pendingDetails = pending.data;
  useEffect(() => {
    if (pendingDetails) dispatch({ type: 'RESUME', details: pendingDetails });
  }, [pendingDetails]);

  // Stable identities: the picker sheet re-runs its focus effect when onClose changes.
  const simple = useMemo(
    () => ({
      continueWithMicrosoft: () => {
        if (microsoft.kind === 'redirect') navigateAway(microsoft.url);
        else dispatch({ type: 'OPEN_MICROSOFT' });
      },
      closePicker: () => dispatch({ type: 'CLOSE_PICKER' }),
      back: () => dispatch({ type: 'BACK' }),
    }),
    [microsoft],
  );

  return {
    state,
    /** True when Microsoft sign-in is the mock's simulated picker (prototype). */
    simulated: microsoft.kind === 'simulated',
    ...simple,

    pickAccount: async (account: string) => {
      dispatch({ type: 'PICK_ACCOUNT', account });
      try {
        dispatch({ type: 'MS_RESULT', result: await pickAccount.mutateAsync(account) });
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
