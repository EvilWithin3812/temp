import {
  NOTIFICATION_TTL_DAYS,
  NOTIFICATIONS_MAX,
  type Notification,
  type NotificationKind,
  type NotificationSettings,
} from '@circle/shared';
import type { Clock } from '../../clock';
import type { Logger } from '../../log';
import type { Viewer } from '../auth';
import { notificationStatus } from './notificationState';
import type { NotificationsRepository } from './repository';
import { GROUP_OF, settingsFrom } from './settings';
import { bodyOf, conversationTitle, isPostKind, POST_TITLES, subjectLine } from './text';
import type {
  EndedPolls,
  NewNotification,
  NotificationPosts,
  NotificationRecord,
  NotificationReplies,
  NotificationSender,
  ReplyEvent,
} from './types';

/**
 * The bell (docs/PRODUCT.md → Notifications). Owned by the notifications module; it never reads
 * another module's tables, and never looks anyone up.
 * - Created after the action commits, through `NotificationSender` (never throws): a reply to my
 *   post or reply, an upvote turned on for my post or reply, a DM message to me, a seat or spot
 *   asked for / accepted / declined (auto-declines too), someone claiming my Lost & Found item.
 *   Never for my own action, and never when my switch for that group is off.
 * - My poll ending: with no scheduled jobs, created when I list the bell, once per poll.
 * - Kept 7 days (NOTIFICATION_TTL_DAYS): my expired ones are deleted when I list, and everyone's
 *   at most once an hour per server when one is created. The list only shows newer ones.
 * - The list never says who did it: a title by kind, the start of MY post or reply (built when
 *   asked, so removed ones drop out) or the subject's name, and a link.
 */
export interface NotificationsService extends NotificationSender {
  /** Mine, newest first (max NOTIFICATIONS_MAX), after deleting expired ones and creating any poll-ended ones due. */
  list(viewer: Viewer): Promise<Notification[]>;
  /** Every unread one of mine → read. */
  markAllRead(viewer: Viewer): Promise<void>;
  /** My switches (all on until I change one). */
  settings(viewer: Viewer): Promise<NotificationSettings>;
  /** Changes the given switches; returns all of them. */
  updateSettings(viewer: Viewer, patch: Partial<NotificationSettings>): Promise<NotificationSettings>;
}

export interface NotificationsServiceDeps {
  repo: NotificationsRepository;
  posts: NotificationPosts;
  replies: NotificationReplies;
  polls: EndedPolls;
  log: Logger;
  now: Clock;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const NOTIFICATION_TTL_MS = NOTIFICATION_TTL_DAYS * DAY_MS;
/** The global sweep of expired items runs at most this often per server. */
export const SWEEP_EVERY_MS = 60 * 60 * 1000;

/** Who a reply notifies, if anyone: the author of what it answers, unless that's the replier. */
function recipientOf(e: ReplyEvent): { kind: NotificationKind; authorId: string } | null {
  const to =
    e.replyToAuthorId === null
      ? { kind: 'reply_to_post' as const, authorId: e.postAuthorId }
      : { kind: 'reply_to_reply' as const, authorId: e.replyToAuthorId };
  return to.authorId === e.replierAuthorId ? null : to;
}

const aboutPost = (postId: string, replyId: string | null) => ({ postId, replyId, conversationId: null, title: null, body: null });

export function createNotificationsService({ repo, posts, replies, polls, log, now }: NotificationsServiceDeps): NotificationsService {
  let lastSweepAt = Number.NEGATIVE_INFINITY;
  const cutoff = () => new Date(now().getTime() - NOTIFICATION_TTL_MS);

  /** Errors are logged by kind and error class only: database errors can quote ids. */
  const failed = (kind: NotificationKind, err: unknown, msg: string) =>
    log.error({ kind, error: err instanceof Error ? err.name : 'unknown' }, msg);

  async function isOn(recipientAuthorId: string, kind: NotificationKind): Promise<boolean> {
    return settingsFrom(await repo.findSettings(recipientAuthorId))[GROUP_OF[kind]];
  }

  /** Everyone's expired items, at most once an hour per server. Never throws. */
  async function sweepIfDue(): Promise<void> {
    const at = now().getTime();
    if (at - lastSweepAt < SWEEP_EVERY_MS) return;
    lastSweepAt = at; // before the delete, so parallel sends don't sweep twice
    try {
      await repo.deleteExpired(cutoff());
    } catch (err) {
      log.error({ error: err instanceof Error ? err.name : 'unknown' }, 'Notification sweep failed');
    }
  }

  /**
   * Creates one item for `recipient` unless it's the actor's own action or their switch is off.
   * `build` runs only then (null: nothing to link to). Never throws: the action stands without its bell.
   */
  async function deliver(
    kind: NotificationKind,
    recipientAuthorId: string,
    actorAuthorId: string,
    build: () => Promise<Omit<NewNotification, 'recipientAuthorId' | 'kind' | 'createdAt'> | null>,
  ): Promise<void> {
    if (recipientAuthorId === actorAuthorId) return;
    try {
      if (!(await isOn(recipientAuthorId, kind))) return;
      const about = await build();
      if (!about) return;
      await repo.insert({ recipientAuthorId, kind, createdAt: now(), ...about });
    } catch (err) {
      failed(kind, err, 'Notification not sent');
      return;
    }
    await sweepIfDue();
  }

  function view(r: NotificationRecord, title: string, body: string, href: string): Notification {
    return {
      id: r.id,
      kind: r.kind,
      title,
      body,
      href,
      createdAt: r.createdAt.toISOString(),
      read: notificationStatus(r.readAt) === 'read',
    };
  }

  return {
    async replyCreated(event) {
      const to = recipientOf(event);
      if (!to) return;
      await deliver(to.kind, to.authorId, event.replierAuthorId, async () => aboutPost(event.postId, event.replyId));
    },

    async upvoted(event) {
      if (event.target === 'post') {
        await deliver('post_upvoted', event.authorId, event.voterAuthorId, async () => aboutPost(event.postId, null));
      } else {
        await deliver('reply_upvoted', event.authorId, event.voterAuthorId, async () => aboutPost(event.postId, event.replyId));
      }
    },

    async conversationEvent(event) {
      await deliver(event.kind, event.recipientAuthorId, event.actorAuthorId, async () => {
        const about = await event.about();
        if (!about) return null;
        return {
          postId: null,
          replyId: null,
          conversationId: about.conversationId,
          title: conversationTitle(event.kind, about.subject),
          body: subjectLine(about.subject),
        };
      });
    },

    async list(viewer) {
      const since = cutoff();
      await repo.deleteExpiredFor(viewer.authorId, since);
      if (await isOn(viewer.authorId, 'poll_ended')) {
        const ended = await polls.endedAmong(await posts.publishedIdsBy(viewer.authorId));
        // Only polls that ended within the last 7 days: older ones would be expired at once.
        const due = [...ended].filter(([, endedAt]) => endedAt > since).map(([postId, endedAt]) => ({ postId, endedAt }));
        await repo.insertPollEnded(viewer.authorId, due);
      }
      const rows = await repo.listFor(viewer.authorId, since, NOTIFICATIONS_MAX);
      const postIds = [...new Set(rows.flatMap((r) => (r.postId ? [r.postId] : [])))];
      const upvotedReplyIds = rows.flatMap((r) => (r.kind === 'reply_upvoted' && r.replyId ? [r.replyId] : []));
      const [postTexts, replyTexts] = await Promise.all([
        posts.publishedTexts(postIds),
        upvotedReplyIds.length > 0 ? replies.publishedTexts(upvotedReplyIds) : Promise.resolve(new Map<string, string>()),
      ]);
      return rows.flatMap((r): Notification[] => {
        if (r.conversationId !== null) {
          return r.title !== null && r.body !== null ? [view(r, r.title, r.body, `/messages/${r.conversationId}`)] : [];
        }
        // About a post: left out once the post (or, for an upvoted reply, the reply) is removed.
        const postText = r.postId ? postTexts.get(r.postId) : undefined;
        if (postText === undefined || !isPostKind(r.kind)) return [];
        const text = r.kind === 'reply_upvoted' ? (r.replyId ? replyTexts.get(r.replyId) : undefined) : postText;
        return text === undefined ? [] : [view(r, POST_TITLES[r.kind], bodyOf(text), `/post/${r.postId}`)];
      });
    },

    async markAllRead(viewer) {
      await repo.markAllRead(viewer.authorId, now());
    },

    async settings(viewer) {
      return settingsFrom(await repo.findSettings(viewer.authorId));
    },

    async updateSettings(viewer, patch) {
      if (Object.keys(patch).length > 0) await repo.mergeSettings(viewer.authorId, patch, now());
      return settingsFrom(await repo.findSettings(viewer.authorId));
    },
  };
}
