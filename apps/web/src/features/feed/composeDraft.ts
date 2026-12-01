import {
  createPostInput, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POST_MAX_LENGTH, type CreatePostInput, type FlairId, type PollDays,
} from '@circle/shared';
import type { PhotoGate } from '../media/photoUploads';

/**
 * Compose form, as plain data. Photos and a poll are mutually exclusive attachments, so they're
 * one field rather than two flags. The photos themselves (and their uploads) live in
 * `usePhotoUploads`; the draft only says photos are the attachment.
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

/** Picks photos as the attachment (dropping a poll); already on stays on. */
export const withPhotos = (d: ComposeDraft): ComposeDraft => (d.attachment === 'photo' ? d : { ...d, attachment: 'photo' });

/** No photos yet: nothing attached until some are picked. */
const NO_PHOTOS: PhotoGate = { ok: true, ids: [] };

/** The input the API receives. Blank poll options are dropped. */
export function toInput(d: ComposeDraft, photoIds: string[] = []): unknown {
  return {
    flair: d.flair ?? undefined,
    text: d.text,
    anonymous: d.anonymous,
    photoIds: d.attachment === 'photo' && photoIds.length ? photoIds : undefined,
    pollOptions: d.attachment === 'poll' ? d.pollOptions.map((o) => o.trim()).filter(Boolean) : undefined,
    pollDays: d.attachment === 'poll' ? d.pollDays : undefined,
  };
}

export type DraftCheck = { ok: true; input: CreatePostInput } | { ok: false; missing: string };

/**
 * Validates with the shared `createPostInput` schema and names the first thing still missing,
 * which the Post button shows in place of its label. Photos must all be uploaded first.
 */
export function checkDraft(d: ComposeDraft, photos: PhotoGate = NO_PHOTOS): DraftCheck {
  const parsed = createPostInput.safeParse(toInput(d, photos.ok ? photos.ids : []));
  if (parsed.success && (d.attachment !== 'photo' || photos.ok)) return { ok: true, input: parsed.data };
  return { ok: false, missing: missingReason(d, photos) };
}

function missingReason(d: ComposeDraft, photos: PhotoGate): string {
  const text = d.text.trim();
  if (!text) return d.attachment === 'poll' ? 'Ask a question' : 'Write something';
  if (text.length > POST_MAX_LENGTH) return `Cut ${text.length - POST_MAX_LENGTH} characters`;
  if (!d.flair) return 'Pick a flair';
  if (d.attachment === 'poll') {
    const filled = d.pollOptions.filter((o) => o.trim()).length;
    if (filled < POLL_MIN_OPTIONS) return `Add ${POLL_MIN_OPTIONS - filled} more option${POLL_MIN_OPTIONS - filled === 1 ? '' : 's'}`;
    if (d.pollOptions.some((o) => o.trim().length > 60)) return 'Shorten an option';
  }
  if (d.attachment === 'photo' && !photos.ok) return photos.missing;
  return 'Check your post';
}
