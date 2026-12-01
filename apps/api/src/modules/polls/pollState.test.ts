import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { assertCanVote, pollEndsAt, pollPhase, pollStatus } from './pollState';

const CREATED = new Date('2026-11-01T10:00:00.000Z');
const ENDS = new Date('2026-11-02T10:00:00.000Z');
const before = new Date(ENDS.getTime() - 1);

describe('poll state', () => {
  it('ends 1, 3 or 7 days after posting', () => {
    expect(pollEndsAt(CREATED, 1)).toEqual(ENDS);
    expect(pollEndsAt(CREATED, 3).toISOString()).toBe('2026-11-04T10:00:00.000Z');
    expect(pollEndsAt(CREATED, 7).toISOString()).toBe('2026-11-08T10:00:00.000Z');
  });

  it('is open until ends_at, then closed', () => {
    expect(pollPhase(ENDS, before)).toBe('open');
    expect(pollPhase(ENDS, ENDS)).toBe('closed');
  });

  it('shows not_voted or voted while open, closed for everyone after', () => {
    expect(pollStatus(ENDS, before, false)).toBe('not_voted');
    expect(pollStatus(ENDS, before, true)).toBe('voted');
    expect(pollStatus(ENDS, ENDS, false)).toBe('closed');
    expect(pollStatus(ENDS, ENDS, true)).toBe('closed');
  });

  it('allows one vote, only while open', () => {
    expect(() => assertCanVote(ENDS, before, false)).not.toThrow();
    expect(() => assertCanVote(ENDS, before, true)).toThrow('You already voted.');
    expect(() => assertCanVote(ENDS, ENDS, false)).toThrow('This poll has closed.');
    expect(() => assertCanVote(ENDS, ENDS, true)).toThrow(AppError);
  });
});
