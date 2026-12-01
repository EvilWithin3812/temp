import { AppError } from '../../http/errors';

/**
 * Reply lifecycle (docs/TECH.md → State machines → Reply). Owned by the threads module; only its
 * service changes a reply's status, and only through `transitionReply()`.
 *
 *   published → removed   (the author deletes it, or an admin removes it: `npm run admin:remove`)
 *
 * `removed` is final. A removed reply still shows in its thread as "deleted" (no text, same
 * author label and upvotes), so replies under it keep their place.
 */
export type ReplyStatus = 'published' | 'removed';

export const REPLY_TRANSITIONS: Readonly<Record<ReplyStatus, readonly ReplyStatus[]>> = {
  published: ['removed'],
  removed: [],
};

export function canTransitionReply(from: ReplyStatus, to: ReplyStatus): boolean {
  return REPLY_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionReply(from: ReplyStatus, to: ReplyStatus): ReplyStatus {
  if (!canTransitionReply(from, to)) throw new AppError('conflict', `This reply is already ${from}`);
  return to;
}
