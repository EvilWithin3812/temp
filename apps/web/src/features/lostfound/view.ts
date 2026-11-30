import type { LostItem } from '@circle/shared';

type Kind = LostItem['kind'];

/** The reply button: the person who owns a found item says so; anyone who found a lost one says that. */
export const replyLabel = (kind: Kind) => (kind === 'found' ? 'This is mine' : 'I found it');

/** The poster's close button. */
export const resolveLabel = (kind: Kind) => (kind === 'found' ? 'Returned to owner' : 'Got it back');

export const kindLabel = (kind: Kind) => (kind === 'found' ? 'FOUND' : 'LOST');

/** "Lost: Blue steel bottle" (DM list and strip). */
export const lostSubjectLine = (s: { itemKind: Kind; what: string }) => `${s.itemKind === 'found' ? 'Found' : 'Lost'}: ${s.what}`;

/** The tag on a closed post, or null while it's open. */
export function closedTag(item: Pick<LostItem, 'status' | 'kind'>): string | null {
  if (item.status === 'resolved') return item.kind === 'found' ? 'RETURNED' : 'GOT IT BACK';
  if (item.status === 'expired') return 'EXPIRED';
  return null;
}

/** What I can do with a post. */
export type LostAction = 'mine' | 'reply' | 'open_chat' | 'closed';

export function lostAction(item: Pick<LostItem, 'isMine' | 'status' | 'conversationId'>): LostAction {
  if (item.isMine) return 'mine';
  if (item.conversationId) return 'open_chat';
  return item.status === 'open' ? 'reply' : 'closed';
}
