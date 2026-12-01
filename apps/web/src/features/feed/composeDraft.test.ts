import { describe, expect, it } from 'vitest';
import { addPollOption, checkDraft, emptyDraft, removePollOption, setPollOption, toggleAttachment, withPhotos, withVideo, type ComposeDraft } from './composeDraft';

const ID1 = '0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60';
const ID2 = '7c1e2d3f-5b6a-4d7e-8f90-a1b2c3d4e5f6';

const draft = (patch: Partial<ComposeDraft>): ComposeDraft => ({ ...emptyDraft, ...patch });

describe('compose draft', () => {
  it('names what is missing, in order', () => {
    expect(checkDraft(emptyDraft)).toEqual({ ok: false, missing: 'Write something' });
    expect(checkDraft(draft({ text: '   ' }))).toEqual({ ok: false, missing: 'Write something' });
    expect(checkDraft(draft({ text: 'x'.repeat(503) }))).toEqual({ ok: false, missing: 'Cut 3 characters' });
    expect(checkDraft(draft({ text: 'hi' }))).toEqual({ ok: false, missing: 'Pick a flair' });
    const poll = toggleAttachment(draft({ text: 'Best chai?', flair: 'food' }), 'poll');
    expect(checkDraft(poll)).toEqual({ ok: false, missing: 'Add 2 more options' });
    expect(checkDraft(setPollOption(poll, 0, 'Nescafe'))).toEqual({ ok: false, missing: 'Add 1 more option' });
  });

  it('builds a valid input', () => {
    expect(checkDraft(draft({ text: ' hi ', flair: 'discussion' }))).toEqual({
      ok: true,
      input: { flair: 'discussion', text: 'hi', anonymous: true },
    });
    const photo = withPhotos(draft({ text: 'look', flair: 'help', anonymous: false }));
    expect(checkDraft(photo, { ok: true, ids: [ID1, ID2] })).toMatchObject({ ok: true, input: { photoIds: [ID1, ID2], anonymous: false } });
    expect(checkDraft({ ...photo, pollDays: 3 }, { ok: true, ids: [ID1] })).not.toMatchObject({ input: { pollDays: 3 } }); // only with a poll
  });

  it('waits for every photo to upload, after text and flair', () => {
    const photo = withPhotos(draft({ text: 'look', flair: 'help' }));
    expect(checkDraft(photo, { ok: false, missing: 'Uploading…' })).toEqual({ ok: false, missing: 'Uploading…' });
    expect(checkDraft(photo, { ok: false, missing: 'Retry or remove photo' })).toEqual({ ok: false, missing: 'Retry or remove photo' });
    expect(checkDraft({ ...photo, flair: null }, { ok: false, missing: 'Uploading…' })).toEqual({ ok: false, missing: 'Pick a flair' });
    // Photos uploading don't matter once a poll replaced them.
    expect(checkDraft(toggleAttachment(photo, 'poll'), { ok: false, missing: 'Uploading…' })).toEqual({ ok: false, missing: 'Add 2 more options' });
  });

  it('drops blank poll options and keeps 2–4', () => {
    let d = toggleAttachment(draft({ text: 'Q', flair: 'food' }), 'poll');
    d = addPollOption(addPollOption(addPollOption(d)));
    expect(d.pollOptions).toHaveLength(4);
    d = setPollOption(setPollOption(d, 0, 'A'), 2, 'C');
    expect(checkDraft(d)).toMatchObject({ ok: true, input: { pollOptions: ['A', 'C'], pollDays: 1 } });
    expect(checkDraft({ ...d, pollDays: 7 })).toMatchObject({ ok: true, input: { pollDays: 7 } });
    d = removePollOption(removePollOption(removePollOption(d, 3), 1), 0);
    expect(d.pollOptions).toEqual(['A', 'C']);
  });

  it('waits for the video and its cover, then sends both ids and no photos', () => {
    const video = withVideo(draft({ text: 'clip', flair: 'meme' }));
    expect(checkDraft(video, undefined, { ok: false, missing: 'Preparing video…' })).toEqual({ ok: false, missing: 'Preparing video…' });
    expect(checkDraft(video, { ok: true, ids: [ID1] }, { ok: true, video: { mediaId: ID1, posterId: ID2 } })).toEqual({
      ok: true,
      input: { flair: 'meme', text: 'clip', anonymous: true, video: { mediaId: ID1, posterId: ID2 } },
    });
    // A video still preparing doesn't matter once photos replaced it.
    expect(checkDraft(withPhotos(video), { ok: true, ids: [ID1] }, { ok: false, missing: 'Preparing video…' })).toMatchObject({ ok: true, input: { photoIds: [ID1] } });
    expect(withVideo(toggleAttachment(emptyDraft, 'poll')).attachment).toBe('video');
  });

  it('photo and poll replace each other', () => {
    const d = toggleAttachment(withPhotos(emptyDraft), 'poll');
    expect(d.attachment).toBe('poll');
    expect(toggleAttachment(d, 'poll').attachment).toBe('none');
    expect(withPhotos(d).attachment).toBe('photo');
    expect(withPhotos(withPhotos(emptyDraft)).attachment).toBe('photo');
  });
});
