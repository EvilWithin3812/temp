import type { PendingDetails, SignInResult } from '../../api';

/**
 * Sign-in (UI) state machine — docs/TECH.md → State machines.
 *
 *   welcome → ms_picking → ms_checking → personal_rejected | confirm_details
 *   confirm_details → entering → done
 *
 * Continue with Microsoft is the only way in (Bennett directory, @bennett.edu.in accounts only).
 * Pure: no I/O. Side effects (API calls) live in `useSignInFlow`, which feeds results back in as events.
 */

export const UNIVERSITY_DOMAIN = '@bennett.edu.in';

export type SignInState =
  | { status: 'welcome' }
  | { status: 'ms_picking'; error: string | null }
  | { status: 'ms_checking'; account: string }
  | { status: 'personal_rejected' }
  | { status: 'confirm_details'; details: PendingDetails; error: string | null }
  | { status: 'entering'; details: PendingDetails }
  | { status: 'done' };

export type SignInEvent =
  | { type: 'OPEN_MICROSOFT' }
  | { type: 'CLOSE_PICKER' }
  | { type: 'PICK_ACCOUNT'; account: string }
  | { type: 'MS_RESULT'; result: SignInResult }
  | { type: 'CONFIRM' }
  | { type: 'CONFIRMED' }
  | { type: 'REQUEST_FAILED'; message: string }
  | { type: 'BACK' };

export const initialSignIn: SignInState = { status: 'welcome' };

export function signInReducer(state: SignInState, event: SignInEvent): SignInState {
  switch (state.status) {
    case 'welcome':
      if (event.type === 'OPEN_MICROSOFT') return { status: 'ms_picking', error: null };
      return state;

    case 'ms_picking':
    case 'personal_rejected':
      if (event.type === 'PICK_ACCOUNT') return { status: 'ms_checking', account: event.account };
      if (event.type === 'CLOSE_PICKER' || event.type === 'BACK') return { status: 'welcome' };
      return state;

    case 'ms_checking':
      if (event.type === 'MS_RESULT') {
        if (event.result.ok) return { status: 'confirm_details', details: event.result.details, error: null };
        return { status: 'personal_rejected' };
      }
      if (event.type === 'REQUEST_FAILED') return { status: 'ms_picking', error: event.message };
      return state;

    case 'confirm_details':
      if (event.type === 'CONFIRM') return { status: 'entering', details: state.details };
      if (event.type === 'BACK') return { status: 'welcome' };
      return state;

    case 'entering':
      if (event.type === 'CONFIRMED') return { status: 'done' };
      if (event.type === 'REQUEST_FAILED') return { status: 'confirm_details', details: state.details, error: event.message };
      return state;

    case 'done':
      return state;
  }
}

/** Which full-page step a state belongs to. The Microsoft picker is a sheet over `welcome`. */
export type SignInStep = 'welcome' | 'confirm';

export function stepOf(state: SignInState): SignInStep {
  switch (state.status) {
    case 'welcome':
    case 'ms_picking':
    case 'ms_checking':
    case 'personal_rejected':
      return 'welcome';
    case 'confirm_details':
    case 'entering':
    case 'done':
      return 'confirm';
  }
}

export const isPickerOpen = (s: SignInState) =>
  s.status === 'ms_picking' || s.status === 'ms_checking' || s.status === 'personal_rejected';
