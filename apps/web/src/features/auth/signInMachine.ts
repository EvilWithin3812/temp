import type { PendingDetails, SignInResult } from '../../api';

/**
 * Sign-in (UI) state machine — docs/TECH.md → State machines.
 *
 *   welcome → ms_picking → ms_checking → personal_rejected | confirm_details
 *   welcome → email_entry → code_sending → code_entry → code_verifying → code_rejected | confirm_details
 *   confirm_details → entering → done
 *
 * Pure: no I/O, no clock. Side effects (API calls, timers) live in `useSignInFlow`, which feeds
 * results back in as events. `now` arrives on events so the resend cooldown stays testable.
 * Only the local part of a university email is held here, and only while signing in.
 */

export const UNIVERSITY_DOMAIN = '@bennett.edu.in';
export const RESEND_COOLDOWN_MS = 30_000;
export const CODE_LENGTH = 6;

export type SignInVia = 'microsoft' | 'email';
export type CodeRejection = 'wrong_code' | 'code_expired' | 'locked';

export type SignInState =
  | { status: 'welcome' }
  | { status: 'ms_picking'; error: string | null }
  | { status: 'ms_checking'; account: string }
  | { status: 'personal_rejected' }
  | { status: 'email_entry'; localPart: string; invalid: boolean; error: string | null }
  | { status: 'code_sending'; localPart: string }
  | { status: 'code_entry'; localPart: string; sentAt: number; error: string | null }
  | { status: 'code_verifying'; localPart: string; sentAt: number }
  | { status: 'code_rejected'; localPart: string; sentAt: number; reason: CodeRejection }
  | { status: 'confirm_details'; via: SignInVia; details: PendingDetails; error: string | null }
  | { status: 'entering'; via: SignInVia; details: PendingDetails }
  | { status: 'done' };

export type SignInEvent =
  | { type: 'OPEN_MICROSOFT' }
  | { type: 'CLOSE_PICKER' }
  | { type: 'PICK_ACCOUNT'; account: string }
  | { type: 'MS_RESULT'; result: SignInResult }
  | { type: 'USE_EMAIL' }
  | { type: 'SEND_CODE'; localPart: string }
  | { type: 'CODE_SENT'; now: number }
  | { type: 'RESEND'; now: number }
  | { type: 'VERIFY'; code: string }
  | { type: 'VERIFY_RESULT'; result: SignInResult }
  | { type: 'CONFIRM' }
  | { type: 'CONFIRMED' }
  | { type: 'REQUEST_FAILED'; message: string }
  | { type: 'BACK' };

export const initialSignIn: SignInState = { status: 'welcome' };

/** The part before @bennett.edu.in: letters, digits, dot, dash, underscore; at least 2 characters. */
export function isValidLocalPart(localPart: string): boolean {
  return /^[a-z0-9._-]{2,}$/i.test(localPart.trim());
}

/** Students sometimes paste the whole address; keep only the local part. */
export function toLocalPart(input: string): string {
  return input.replace(/@.*/, '').trim();
}

export const isCompleteCode = (code: string) => new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code);

/** Whole seconds left before another code may be sent (0 when allowed). */
export function resendSecondsLeft(sentAt: number, now: number): number {
  const ms = sentAt + RESEND_COOLDOWN_MS - now;
  return Math.min(RESEND_COOLDOWN_MS / 1000, Math.max(0, Math.ceil(ms / 1000)));
}

export function signInReducer(state: SignInState, event: SignInEvent): SignInState {
  switch (state.status) {
    case 'welcome':
      if (event.type === 'OPEN_MICROSOFT') return { status: 'ms_picking', error: null };
      if (event.type === 'USE_EMAIL') return { status: 'email_entry', localPart: '', invalid: false, error: null };
      return state;

    case 'ms_picking':
    case 'personal_rejected':
      if (event.type === 'PICK_ACCOUNT') return { status: 'ms_checking', account: event.account };
      if (event.type === 'CLOSE_PICKER' || event.type === 'BACK') return { status: 'welcome' };
      return state;

    case 'ms_checking':
      if (event.type === 'MS_RESULT') {
        if (event.result.ok) return { status: 'confirm_details', via: 'microsoft', details: event.result.details, error: null };
        return { status: 'personal_rejected' };
      }
      if (event.type === 'REQUEST_FAILED') return { status: 'ms_picking', error: event.message };
      return state;

    case 'email_entry':
      if (event.type === 'SEND_CODE') {
        const localPart = toLocalPart(event.localPart);
        if (!isValidLocalPart(localPart)) return { ...state, localPart, invalid: true, error: null };
        return { status: 'code_sending', localPart };
      }
      if (event.type === 'BACK') return { status: 'welcome' };
      return state;

    case 'code_sending':
      if (event.type === 'CODE_SENT') return { status: 'code_entry', localPart: state.localPart, sentAt: event.now, error: null };
      if (event.type === 'REQUEST_FAILED') return { status: 'email_entry', localPart: state.localPart, invalid: false, error: event.message };
      return state;

    case 'code_entry':
    case 'code_rejected':
      if (event.type === 'VERIFY' && isCompleteCode(event.code)) {
        return { status: 'code_verifying', localPart: state.localPart, sentAt: state.sentAt };
      }
      if (event.type === 'RESEND' && resendSecondsLeft(state.sentAt, event.now) === 0) {
        return { status: 'code_entry', localPart: state.localPart, sentAt: event.now, error: null };
      }
      if (event.type === 'BACK') return { status: 'email_entry', localPart: state.localPart, invalid: false, error: null };
      return state;

    case 'code_verifying':
      if (event.type === 'VERIFY_RESULT') {
        if (event.result.ok) return { status: 'confirm_details', via: 'email', details: event.result.details, error: null };
        const reason = event.result.reason === 'personal_account' ? 'wrong_code' : event.result.reason;
        return { status: 'code_rejected', localPart: state.localPart, sentAt: state.sentAt, reason };
      }
      if (event.type === 'REQUEST_FAILED') return { status: 'code_entry', localPart: state.localPart, sentAt: state.sentAt, error: event.message };
      return state;

    case 'confirm_details':
      if (event.type === 'CONFIRM') return { status: 'entering', via: state.via, details: state.details };
      if (event.type === 'BACK') return { status: 'welcome' };
      return state;

    case 'entering':
      if (event.type === 'CONFIRMED') return { status: 'done' };
      if (event.type === 'REQUEST_FAILED') return { status: 'confirm_details', via: state.via, details: state.details, error: event.message };
      return state;

    case 'done':
      return state;
  }
}

/** Which full-page step a state belongs to. The Microsoft picker is a sheet over `welcome`. */
export type SignInStep = 'welcome' | 'email' | 'code' | 'confirm';

export function stepOf(state: SignInState): SignInStep {
  switch (state.status) {
    case 'welcome':
    case 'ms_picking':
    case 'ms_checking':
    case 'personal_rejected':
      return 'welcome';
    case 'email_entry':
    case 'code_sending':
      return 'email';
    case 'code_entry':
    case 'code_verifying':
    case 'code_rejected':
      return 'code';
    case 'confirm_details':
    case 'entering':
    case 'done':
      return 'confirm';
  }
}

export const isPickerOpen = (s: SignInState) =>
  s.status === 'ms_picking' || s.status === 'ms_checking' || s.status === 'personal_rejected';
