import { AppError } from '../../http/errors';

/**
 * Post lifecycle (docs/TECH.md → State machines → Post). Owned by the feed module; only its
 * service changes a post's status, and only through `transitionPost()`.
 *
 *   published → removed   (the author deletes it, or an admin removes it: `npm run admin:remove`)
 *
 * `removed` is final: the post is gone for everyone. The hot score is a derived column, not a state.
 */
export type PostStatus = 'published' | 'removed';

export const POST_TRANSITIONS: Readonly<Record<PostStatus, readonly PostStatus[]>> = {
  published: ['removed'],
  removed: [],
};

export function canTransitionPost(from: PostStatus, to: PostStatus): boolean {
  return POST_TRANSITIONS[from].includes(to);
}

/** Returns `to`, or throws `conflict` for an illegal transition. */
export function transitionPost(from: PostStatus, to: PostStatus): PostStatus {
  if (!canTransitionPost(from, to)) throw new AppError('conflict', `This post is already ${from}`);
  return to;
}
