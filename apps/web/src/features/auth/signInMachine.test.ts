import { describe, expect, it } from 'vitest';
import type { PendingDetails } from '../../api';
import {
  initialSignIn, isPickerOpen, isValidLocalPart, resendSecondsLeft, signInReducer as r, stepOf, toLocalPart,
  type SignInEvent, type SignInState,
} from './signInMachine';

const details: PendingDetails = { fullName: 'Kabir Malhotra', enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4 };
const run = (events: SignInEvent[], from: SignInState = initialSignIn) => events.reduce(r, from);
const statuses = (events: SignInEvent[]) => {
  const out = [initialSignIn];
  for (const e of events) out.push(r(out.at(-1)!, e));
  return out.map((s) => s.status);
};

describe('sign-in machine', () => {
  it('Microsoft: welcome → ms_picking → ms_checking → confirm_details → entering → done', () => {
    expect(
      statuses([
        { type: 'OPEN_MICROSOFT' },
        { type: 'PICK_ACCOUNT', account: 'e23bbau0107@bennett.edu.in' },
        { type: 'MS_RESULT', result: { ok: true, details } },
        { type: 'CONFIRM' },
        { type: 'CONFIRMED' },
      ]),
    ).toEqual(['welcome', 'ms_picking', 'ms_checking', 'confirm_details', 'entering', 'done']);
  });

  it('rejects a personal Microsoft account and lets the student pick again', () => {
    const s = run([{ type: 'OPEN_MICROSOFT' }, { type: 'PICK_ACCOUNT', account: 'kabir.m@outlook.com' }, { type: 'MS_RESULT', result: { ok: false, reason: 'personal_account' } }]);
    expect(s).toEqual({ status: 'personal_rejected' });
    expect(isPickerOpen(s)).toBe(true);
    expect(r(s, { type: 'PICK_ACCOUNT', account: 'x@bennett.edu.in' }).status).toBe('ms_checking');
    expect(r(s, { type: 'CLOSE_PICKER' })).toEqual(initialSignIn);
  });

  it('email code: welcome → email_entry → code_sending → code_entry → code_verifying → confirm_details', () => {
    expect(
      statuses([
        { type: 'USE_EMAIL' },
        { type: 'SEND_CODE', localPart: 'e23bbau0107' },
        { type: 'CODE_SENT', now: 1000 },
        { type: 'VERIFY', code: '123456' },
        { type: 'VERIFY_RESULT', result: { ok: true, details: { ...details, fullName: null } } },
      ]),
    ).toEqual(['welcome', 'email_entry', 'code_sending', 'code_entry', 'code_verifying', 'confirm_details']);
  });

  it('flags an invalid email instead of sending, and strips a pasted domain', () => {
    const bad = run([{ type: 'USE_EMAIL' }, { type: 'SEND_CODE', localPart: ' ' }]);
    expect(bad).toMatchObject({ status: 'email_entry', invalid: true });
    const ok = run([{ type: 'USE_EMAIL' }, { type: 'SEND_CODE', localPart: 'e23bbau0107@bennett.edu.in' }]);
    expect(ok).toEqual({ status: 'code_sending', localPart: 'e23bbau0107' });
  });

  it('a wrong code goes to code_rejected and can be retried', () => {
    const s = run([
      { type: 'USE_EMAIL' }, { type: 'SEND_CODE', localPart: 'e23bbau0107' }, { type: 'CODE_SENT', now: 0 },
      { type: 'VERIFY', code: '000000' }, { type: 'VERIFY_RESULT', result: { ok: false, reason: 'wrong_code' } },
    ]);
    expect(s).toMatchObject({ status: 'code_rejected', reason: 'wrong_code' });
    expect(r(s, { type: 'VERIFY', code: '111111' }).status).toBe('code_verifying');
  });

  it('ignores VERIFY until the code has 6 digits', () => {
    const s = run([{ type: 'USE_EMAIL' }, { type: 'SEND_CODE', localPart: 'ab' }, { type: 'CODE_SENT', now: 0 }]);
    expect(r(s, { type: 'VERIFY', code: '123' })).toBe(s);
    expect(r(s, { type: 'VERIFY', code: '12345a' })).toBe(s);
  });

  it('enforces the 30-second resend cooldown', () => {
    const s = run([{ type: 'USE_EMAIL' }, { type: 'SEND_CODE', localPart: 'ab' }, { type: 'CODE_SENT', now: 10_000 }]);
    expect(resendSecondsLeft(10_000, 10_000)).toBe(30);
    expect(resendSecondsLeft(10_000, 39_100)).toBe(1);
    expect(resendSecondsLeft(10_000, 40_000)).toBe(0);
    expect(r(s, { type: 'RESEND', now: 20_000 })).toBe(s);
    expect(r(s, { type: 'RESEND', now: 40_000 })).toMatchObject({ status: 'code_entry', sentAt: 40_000 });
  });

  it('returns to the previous interactive step when a request fails', () => {
    const sending = run([{ type: 'USE_EMAIL' }, { type: 'SEND_CODE', localPart: 'ab' }]);
    expect(r(sending, { type: 'REQUEST_FAILED', message: 'Offline' })).toMatchObject({ status: 'email_entry', localPart: 'ab', error: 'Offline' });
    const entering: SignInState = { status: 'entering', via: 'email', details };
    expect(r(entering, { type: 'REQUEST_FAILED', message: 'Offline' })).toMatchObject({ status: 'confirm_details', error: 'Offline' });
    const checking = run([{ type: 'OPEN_MICROSOFT' }, { type: 'PICK_ACCOUNT', account: 'a' }]);
    expect(r(checking, { type: 'REQUEST_FAILED', message: 'Offline' })).toEqual({ status: 'ms_picking', error: 'Offline' });
  });

  it('BACK walks one step back', () => {
    const code = run([{ type: 'USE_EMAIL' }, { type: 'SEND_CODE', localPart: 'ab' }, { type: 'CODE_SENT', now: 0 }]);
    expect(r(code, { type: 'BACK' })).toMatchObject({ status: 'email_entry', localPart: 'ab' });
    expect(r(r(code, { type: 'BACK' }), { type: 'BACK' })).toEqual(initialSignIn);
  });

  it('ignores events that are not allowed', () => {
    expect(r(initialSignIn, { type: 'CONFIRM' })).toBe(initialSignIn);
    const entering: SignInState = { status: 'entering', via: 'microsoft', details };
    expect(r(entering, { type: 'BACK' })).toBe(entering);
    expect(r({ status: 'done' }, { type: 'BACK' })).toEqual({ status: 'done' });
  });

  it('maps states to steps', () => {
    expect(stepOf({ status: 'personal_rejected' })).toBe('welcome');
    expect(stepOf({ status: 'code_sending', localPart: 'a' })).toBe('email');
    expect(stepOf({ status: 'code_rejected', localPart: 'a', sentAt: 0, reason: 'locked' })).toBe('code');
    expect(stepOf({ status: 'entering', via: 'email', details })).toBe('confirm');
  });

  it('validates local parts', () => {
    expect(isValidLocalPart('e23bbau0107')).toBe(true);
    expect(isValidLocalPart('a')).toBe(false);
    expect(isValidLocalPart('a b')).toBe(false);
    expect(toLocalPart('x.y@bennett.edu.in')).toBe('x.y');
  });
});
