import { describe, expect, it } from 'vitest';
import type { PendingDetails } from '../../api';
import { initialSignIn, initSignIn, isPickerOpen, signInReducer as r, stepOf, type SignInEvent, type SignInState } from './signInMachine';

const details: PendingDetails = { kind: 'student', fullName: 'Kabir Malhotra', enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4 };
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

  it('returns to the previous interactive step when a request fails', () => {
    const entering: SignInState = { status: 'entering', details };
    expect(r(entering, { type: 'REQUEST_FAILED', message: 'Offline' })).toMatchObject({ status: 'confirm_details', error: 'Offline' });
    const checking = run([{ type: 'OPEN_MICROSOFT' }, { type: 'PICK_ACCOUNT', account: 'a' }]);
    expect(r(checking, { type: 'REQUEST_FAILED', message: 'Offline' })).toEqual({ status: 'ms_picking', error: 'Offline' });
  });

  it('RESUME: a pending account goes from welcome straight to confirm_details', () => {
    expect(r(initialSignIn, { type: 'RESUME', details })).toEqual({ status: 'confirm_details', details, error: null });
    expect(r(initSignIn('cancelled'), { type: 'RESUME', details }).status).toBe('confirm_details');
    // Only from welcome: it never interrupts the picker or the details step.
    const picking = r(initialSignIn, { type: 'OPEN_MICROSOFT' });
    expect(r(picking, { type: 'RESUME', details })).toBe(picking);
  });

  it('starts on welcome with a notice when the last sign-in failed', () => {
    expect(initSignIn('suspended')).toEqual({ status: 'welcome', notice: 'suspended' });
    expect(initSignIn()).toBe(initialSignIn);
    // The notice is dropped once the student tries again.
    expect(r(r(initSignIn('failed'), { type: 'OPEN_MICROSOFT' }), { type: 'CLOSE_PICKER' })).toEqual(initialSignIn);
  });

  it('BACK from the details step returns to welcome', () => {
    const confirm: SignInState = { status: 'confirm_details', details, error: null };
    expect(r(confirm, { type: 'BACK' })).toEqual(initialSignIn);
  });

  it('ignores events that are not allowed', () => {
    expect(r(initialSignIn, { type: 'CONFIRM' })).toBe(initialSignIn);
    expect(r(initialSignIn, { type: 'PICK_ACCOUNT', account: 'a' })).toBe(initialSignIn);
    const entering: SignInState = { status: 'entering', details };
    expect(r(entering, { type: 'BACK' })).toBe(entering);
    expect(r({ status: 'done' }, { type: 'BACK' })).toEqual({ status: 'done' });
  });

  it('maps states to steps', () => {
    expect(stepOf({ status: 'personal_rejected' })).toBe('welcome');
    expect(stepOf({ status: 'ms_checking', account: 'a' })).toBe('welcome');
    expect(stepOf({ status: 'entering', details })).toBe('confirm');
  });
});
