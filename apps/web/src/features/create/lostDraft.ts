import { createLostItemInput, LOST_CHECK_MAX, LOST_MAX_PHOTOS, LOST_WHAT_MAX, LOST_WHERE_MAX, type CreateLostItemInput } from '@circle/shared';
import type { PhotoGate } from '../media/photoUploads';
import { missing, validated, type DraftCheck } from './draft';

export { LOST_CHECK_MAX, LOST_WHAT_MAX, LOST_WHERE_MAX };
export const LOST_WHENS = ['Today', 'Yesterday', 'This week'] as const;
export type LostWhen = (typeof LOST_WHENS)[number];

/** The form fields. The photo (and its upload) lives in `usePhotoUploads('lost', …)`. */
export interface LostDraft {
  kind: CreateLostItemInput['kind'];
  what: string;
  /** Free text: "Library, 2nd floor", "Block C washroom"… */
  where: string;
  when: LostWhen;
  /** Found items only: whether to ask people who reply a check question. */
  askCheck: boolean;
  checkQuestion: string;
  /** On by default (docs/PRODUCT.md → Privacy). Staff can't turn it off. */
  anonymous: boolean;
}

export const initialLostDraft: LostDraft = {
  kind: 'lost', what: '', where: '', when: 'Today', askCheck: true, checkQuestion: '', anonymous: true,
};

/** "Today" → now, "Yesterday" → a day ago, "This week" → three days ago (shown as "3d"). */
export function whenIso(when: LostWhen, now: Date): string {
  const daysAgo = { Today: 0, Yesterday: 1, 'This week': 3 }[when];
  return new Date(now.getTime() - daysAgo * 86_400_000).toISOString();
}

const usesCheck = (d: LostDraft) => d.kind === 'found' && d.askCheck;

/** The photo is optional; if one was picked, it must have uploaded before posting. */
export function checkLost(d: LostDraft, now: Date, photos: PhotoGate = { ok: true, ids: [] }): DraftCheck<CreateLostItemInput> {
  const what = d.what.trim();
  if (!what) return missing('Say what it is');
  if (what.length > LOST_WHAT_MAX) return missing('Shorten the description');
  const where = d.where.trim();
  if (!where) return missing(d.kind === 'found' ? 'Say where you found it' : 'Say where you last had it');
  if (where.length > LOST_WHERE_MAX) return missing('Shorten the place');
  const checkQuestion = d.checkQuestion.trim();
  if (usesCheck(d) && !checkQuestion) return missing('Write the check question');
  if (usesCheck(d) && checkQuestion.length > LOST_CHECK_MAX) return missing('Shorten the check question');
  if (!photos.ok) return missing(photos.missing);
  const ids = photos.ids.slice(0, LOST_MAX_PHOTOS);
  return validated(createLostItemInput, {
    kind: d.kind,
    what,
    where,
    when: whenIso(d.when, now),
    checkQuestion: usesCheck(d) ? checkQuestion : undefined,
    anonymous: d.anonymous,
    photoIds: ids.length ? ids : undefined,
  });
}

/** Live footer line: "Found: Black earbuds case · Library · today". */
export function lostSummary(d: LostDraft): string {
  const what = d.what.trim();
  if (!what) return 'Describe the item to continue';
  return [`${d.kind === 'found' ? 'Found' : 'Lost'}: ${what}`, d.where.trim(), d.when.toLowerCase()].filter(Boolean).join(' · ');
}
