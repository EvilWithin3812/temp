import type { NotificationReplies } from '../notifications';
import type { ThreadsRepository } from './repository';

/**
 * Threads' reply lookup for the bell (notifications' `NotificationReplies` port), straight on its
 * repository, so notifications never needs the threads service. Published replies only.
 */
export function createReplyLookup(repo: ThreadsRepository): NotificationReplies {
  return {
    publishedTexts: (replyIds) => repo.publishedTexts(replyIds),
  };
}
