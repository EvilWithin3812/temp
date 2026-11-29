import { useMemo, useReducer } from 'react';
import type { ConfirmDetailsInput } from '../../api';
import { useConfirmDetails } from '../session/hooks';
import { useSignInWithMicrosoft } from '../session/signInHooks';
import { initialSignIn, signInReducer, type SignInState } from './signInMachine';

const NETWORK_ERROR = "Couldn't reach Circle. Check your connection and try again.";

/**
 * Drives the sign-in machine: each action dispatches an event, runs the API call, then feeds
 * the result back in. Components only read `state` and call these actions.
 */
export function useSignInFlow(onDone: () => void) {
  const [state, dispatch] = useReducer(signInReducer, initialSignIn);
  const signInWithMicrosoft = useSignInWithMicrosoft();
  const confirmDetails = useConfirmDetails();

  // Stable identities: the picker sheet re-runs its focus effect when onClose changes.
  const simple = useMemo(
    () => ({
      openMicrosoft: () => dispatch({ type: 'OPEN_MICROSOFT' }),
      closePicker: () => dispatch({ type: 'CLOSE_PICKER' }),
      back: () => dispatch({ type: 'BACK' }),
    }),
    [],
  );

  return {
    state,
    ...simple,

    pickAccount: async (account: string) => {
      dispatch({ type: 'PICK_ACCOUNT', account });
      try {
        dispatch({ type: 'MS_RESULT', result: await signInWithMicrosoft.mutateAsync(account) });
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
