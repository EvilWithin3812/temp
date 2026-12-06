import type { NotificationKind } from '@circle/shared';
import type { IconName } from '../../ui';

/** The line icon for each bell item, by kind (same icons as the Create menu for rides, sports, lost & found). */
export const NOTIFICATION_ICON: Record<NotificationKind, IconName> = {
  reply_to_post: 'reply',
  reply_to_reply: 'reply',
  poll_ended: 'poll',
  post_upvoted: 'up',
  reply_upvoted: 'up',
  dm_message: 'chat',
  ride_request: 'car',
  ride_accepted: 'car',
  ride_declined: 'car',
  ride_removed: 'car',
  match_request: 'ball',
  match_accepted: 'ball',
  match_declined: 'ball',
  match_removed: 'ball',
  lost_claim: 'pin',
  group_message: 'chat',
  ride_new_host: 'car',
  match_new_host: 'ball',
};
