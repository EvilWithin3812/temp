import type { PollDays, PollView } from '@circle/shared';
import { AppError } from '../../http/errors';

/**
 * Poll / vote (docs/TECH.md → State machines → Poll / vote). Owned by the polls module.
 *
 *   poll        open → closed        at `ends_at` (1, 3 or 7 days after posting); derived, never stored
 *   per person  not_voted → voted    once, final
 *
 * What a person sees follows from both: `closed` for everyone once the poll has ended, otherwise
 * `voted` or `not_voted` (the only status that hides per-option counts).
 */
export type PollPhase = 'open' | 'closed';
export type PollStatus = PollView['status'];

const DAY_MS = 24 * 60 * 60 * 1000;

export function pollEndsAt(createdAt: Date, days: PollDays): Date {
  return new Date(createdAt.getTime() + days * DAY_MS);
}

export function pollPhase(endsAt: Date, now: Date): PollPhase {
  return now.getTime() >= endsAt.getTime() ? 'closed' : 'open';
}

export function pollStatus(endsAt: Date, now: Date, voted: boolean): PollStatus {
  if (pollPhase(endsAt, now) === 'closed') return 'closed';
  return voted ? 'voted' : 'not_voted';
}

/** Throws `conflict` unless the person may vote now (poll open, not voted yet). */
export function assertCanVote(endsAt: Date, now: Date, voted: boolean): void {
  if (pollPhase(endsAt, now) === 'closed') throw new AppError('conflict', 'This poll has closed.');
  if (voted) throw new AppError('conflict', 'You already voted.');
}
