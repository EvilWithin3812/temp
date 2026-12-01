import { describe, expect, it } from 'vitest';
import { addPollOption, checkDraft, emptyDraft, removePollOption, setPollOption, toggleAttachment, type ComposeDraft } from './composeDraft';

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
    const photo = toggleAttachment(draft({ text: 'look', flair: 'help', anonymous: false }), 'photo');
    expect(checkDraft(photo)).toMatchObject({ ok: true, input: { imageLabel: 'Photo attached', anonymous: false } });
    expect(checkDraft({ ...photo, pollDays: 3 })).not.toMatchObject({ input: { pollDays: 3 } }); // only with a poll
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

  it('photo and poll replace each other', () => {
    const d = toggleAttachment(toggleAttachment(emptyDraft, 'photo'), 'poll');
    expect(d.attachment).toBe('poll');
    expect(toggleAttachment(d, 'poll').attachment).toBe('none');
  });
});
