import {
  createPostInput, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POST_MAX_LENGTH, type CreatePostInput, type FlairId, type PollDays,
} from '@circle/shared';

/**
 * Compose form, as plain data. Photo and poll are mutually exclusive attachments, so they're
 * one field rather than two flags.
 */
export type Attachment = 'none' | 'photo' | 'poll';

export interface ComposeDraft {
  anonymous: boolean;
  text: string;
  flair: FlairId | null;
  attachment: Attachment;
  pollOptions: string[];
  /** How long the poll stays open. */
  pollDays: PollDays;
}

/** Simulated photo upload: the prototype attaches a label instead of a file. */
export const PHOTO_LABEL = 'Photo attached';

export const emptyDraft: ComposeDraft = {
  anonymous: true,
  text: '',
  flair: null,
  attachment: 'none',
  pollOptions: ['', ''],
  pollDays: 1,
};

export const toggleAttachment = (d: ComposeDraft, a: Exclude<Attachment, 'none'>): ComposeDraft => ({
  ...d,
  attachment: d.attachment === a ? 'none' : a,
});

export const addPollOption = (d: ComposeDraft): ComposeDraft =>
  d.pollOptions.length >= POLL_MAX_OPTIONS ? d : { ...d, pollOptions: [...d.pollOptions, ''] };

export const removePollOption = (d: ComposeDraft, index: number): ComposeDraft =>
  d.pollOptions.length <= POLL_MIN_OPTIONS ? d : { ...d, pollOptions: d.pollOptions.filter((_, i) => i !== index) };

export const setPollOption = (d: ComposeDraft, index: number, value: string): ComposeDraft => ({
  ...d,
  pollOptions: d.pollOptions.map((o, i) => (i === index ? value : o)),
});

/** The input the API receives. Blank poll options are dropped. */
export function toInput(d: ComposeDraft): unknown {
  return {
    flair: d.flair ?? undefined,
    text: d.text,
    anonymous: d.anonymous,
    imageLabel: d.attachment === 'photo' ? PHOTO_LABEL : undefined,
    pollOptions: d.attachment === 'poll' ? d.pollOptions.map((o) => o.trim()).filter(Boolean) : undefined,
    pollDays: d.attachment === 'poll' ? d.pollDays : undefined,
  };
}

export type DraftCheck = { ok: true; input: CreatePostInput } | { ok: false; missing: string };

/**
 * Validates with the shared `createPostInput` schema and names the first thing still missing,
 * which the Post button shows in place of its label.
 */
export function checkDraft(d: ComposeDraft): DraftCheck {
  const parsed = createPostInput.safeParse(toInput(d));
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, missing: missingReason(d) };
}

function missingReason(d: ComposeDraft): string {
  const text = d.text.trim();
  if (!text) return d.attachment === 'poll' ? 'Ask a question' : 'Write something';
  if (text.length > POST_MAX_LENGTH) return `Cut ${text.length - POST_MAX_LENGTH} characters`;
  if (!d.flair) return 'Pick a flair';
  if (d.attachment === 'poll') {
    const filled = d.pollOptions.filter((o) => o.trim()).length;
    if (filled < POLL_MIN_OPTIONS) return `Add ${POLL_MIN_OPTIONS - filled} more option${POLL_MIN_OPTIONS - filled === 1 ? '' : 's'}`;
    if (d.pollOptions.some((o) => o.trim().length > 60)) return 'Shorten an option';
  }
  return 'Check your post';
}
