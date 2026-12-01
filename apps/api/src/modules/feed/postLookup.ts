import type { FeedRepository } from './repository';
import type { PostLookup } from './types';

/** The feed's `PostLookup` port, straight on its repository (so threads never needs the feed service). */
export function createPostLookup(repo: FeedRepository): PostLookup {
  return {
    async forThread(postId) {
      const post = await repo.findById(postId);
      return post && post.status === 'published' ? { authorId: post.authorId, anonymous: post.anonymous } : null;
    },
  };
}
