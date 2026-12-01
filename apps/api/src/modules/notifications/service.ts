import { NOTIFICATIONS_MAX, type Notification, type NotificationKind } from '@circle/shared';
import type { Clock } from '../../clock';
import type { Logger } from '../../log';
import type { Viewer } from '../auth';
import { notificationStatus } from './notificationState';
import type { NotificationsRepository } from './repository';
import type { EndedPolls, NotificationPosts, NotificationRecord, NotificationSender, ReplyEvent } from './types';

/**
 * The Feed bell (docs/PRODUCT.md → Community feed → Notifications, build step 6). Owned by the
 * notifications module; it never reads another module's tables, and never looks anyone up.
 * - A reply to my post, or to my reply, notifies me (one per reply; never for my own reply).
 * - My poll ending: with no scheduled jobs yet, created when I list the bell, once per poll.
 * - The list is built when asked: title by kind, the start of MY post as the body, a link to the
 *   thread. It never says who replied, and never shows a removed post.
 */
export interface NotificationsService extends NotificationSender {
  /** Mine, newest first (max NOTIFICATIONS_MAX), after creating any poll-ended ones due. */
  list(viewer: Viewer): Promise<Notification[]>;
  /** Every unread one of mine → read. */
  markAllRead(viewer: Viewer): Promise<void>;
}

export interface NotificationsServiceDeps {
  repo: NotificationsRepository;
  posts: NotificationPosts;
  polls: EndedPolls;
  log: Logger;
  now: Clock;
}

const TITLES: Readonly<Record<NotificationKind, string>> = {
  reply_to_post: 'New reply on your post',
  reply_to_reply: 'New reply to your reply',
  poll_ended: 'Your poll ended',
};

export const BODY_MAX = 80;

/** The first BODY_MAX characters (whole code points), with an ellipsis if cut. */
export function bodyOf(text: string): string {
  const chars = [...text];
  return chars.length > BODY_MAX ? `${chars.slice(0, BODY_MAX).join('')}…` : text;
}

/** Who a reply notifies, if anyone: the author of what it answers, unless that's the replier. */
function recipientOf(e: ReplyEvent): { kind: NotificationKind; authorId: string } | null {
  const to =
    e.replyToAuthorId === null
      ? { kind: 'reply_to_post' as const, authorId: e.postAuthorId }
      : { kind: 'reply_to_reply' as const, authorId: e.replyToAuthorId };
  return to.authorId === e.replierAuthorId ? null : to;
}

export function createNotificationsService({ repo, posts, polls, log, now }: NotificationsServiceDeps): NotificationsService {
  function toView(r: NotificationRecord, text: string): Notification {
    return {
      id: r.id,
      kind: r.kind,
      title: TITLES[r.kind],
      body: bodyOf(text),
      href: `/post/${r.postId}`,
      createdAt: r.createdAt.toISOString(),
      read: notificationStatus(r.readAt) === 'read',
    };
  }

  return {
    async replyCreated(event) {
      const to = recipientOf(event);
      if (!to) return;
      try {
        await repo.insert({ recipientAuthorId: to.authorId, kind: to.kind, postId: event.postId, replyId: event.replyId, createdAt: now() });
      } catch (err) {
        // The reply stands without its notification. Only the kind and error class are logged:
        // database errors can quote ids, and nothing here may tie a person to content.
        log.error({ kind: to.kind, error: err instanceof Error ? err.name : 'unknown' }, 'Notification not sent');
      }
    },

    async list(viewer) {
      const ended = await polls.endedAmong(await posts.publishedIdsBy(viewer.authorId));
      await repo.insertPollEnded(viewer.authorId, [...ended].map(([postId, endedAt]) => ({ postId, endedAt })));
      const rows = await repo.listFor(viewer.authorId, NOTIFICATIONS_MAX);
      const texts = await posts.publishedTexts([...new Set(rows.map((r) => r.postId))]);
      // Notifications about a removed post are left out (it is gone for everyone).
      return rows.flatMap((r) => {
        const text = texts.get(r.postId);
        return text === undefined ? [] : [toView(r, text)];
      });
    },

    async markAllRead(viewer) {
      await repo.markAllRead(viewer.authorId, now());
    },
  };
}
