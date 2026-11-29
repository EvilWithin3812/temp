import { createLostItemInput, type CreateLostItemInput } from '@circle/shared';
import { missing, validated, type DraftCheck } from './draft';

export const LOST_PLACES = ['Library', 'Mess', 'Block A', 'Block B', 'Block C', 'Sports complex', 'Hostel circle'] as const;
export const LOST_WHENS = ['Today', 'Yesterday', 'This week'] as const;
export type LostWhen = (typeof LOST_WHENS)[number];

export const LOST_WHAT_MAX = createLostItemInput.shape.what.maxLength ?? 80;
export const LOST_CHECK_MAX = createLostItemInput.shape.checkQuestion.unwrap().maxLength ?? 120;

export interface LostDraft {
  kind: CreateLostItemInput['kind'];
  what: string;
  where: string | null;
  when: LostWhen;
  photo: boolean;
  /** Found items only: whether to ask claimers a check question. */
  askCheck: boolean;
  checkQuestion: string;
  /** On by default (docs/PRODUCT.md → Privacy). */
  anonymous: boolean;
}

export const initialLostDraft: LostDraft = {
  kind: 'lost', what: '', where: null, when: 'Today', photo: false, askCheck: true, checkQuestion: '', anonymous: true,
};

/** "Today" → now, "Yesterday" → a day ago, "This week" → three days ago (shown as "3d"). */
export function whenIso(when: LostWhen, now: Date): string {
  const daysAgo = { Today: 0, Yesterday: 1, 'This week': 3 }[when];
  return new Date(now.getTime() - daysAgo * 86_400_000).toISOString();
}

const usesCheck = (d: LostDraft) => d.kind === 'found' && d.askCheck;

export function checkLost(d: LostDraft, now: Date): DraftCheck<CreateLostItemInput> {
  const what = d.what.trim();
  if (!what) return missing('Say what it is');
  if (what.length > LOST_WHAT_MAX) return missing('Shorten the description');
  if (!d.where) return missing(d.kind === 'found' ? 'Pick where you found it' : 'Pick where you last had it');
  const checkQuestion = d.checkQuestion.trim();
  if (usesCheck(d) && !checkQuestion) return missing('Write the check question');
  if (usesCheck(d) && checkQuestion.length > LOST_CHECK_MAX) return missing('Shorten the check question');
  return validated(createLostItemInput, {
    kind: d.kind,
    what,
    where: d.where,
    when: whenIso(d.when, now),
    imageLabel: d.photo ? what : undefined,
    checkQuestion: usesCheck(d) ? checkQuestion : undefined,
    anonymous: d.anonymous,
  });
}

/** Live footer line: "Found: Black earbuds case · Library · today". */
export function lostSummary(d: LostDraft): string {
  const what = d.what.trim();
  if (!what) return 'Describe the item to continue';
  return [`${d.kind === 'found' ? 'Found' : 'Lost'}: ${what}`, d.where, d.when.toLowerCase()].filter(Boolean).join(' · ');
}
