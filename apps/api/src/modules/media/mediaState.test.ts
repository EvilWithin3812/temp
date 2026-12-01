import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionMedia, isUnfinishedUploadStale, MEDIA_TRANSITIONS, transitionMedia } from './mediaState';

describe('media upload state machine', () => {
  it('goes requested → ready → attached, nothing else', () => {
    expect(MEDIA_TRANSITIONS).toEqual({ requested: ['ready'], ready: ['attached'], attached: [] });
    expect(transitionMedia('requested', 'ready')).toBe('ready');
    expect(transitionMedia('ready', 'attached')).toBe('attached');
    expect(canTransitionMedia('requested', 'attached')).toBe(false);
    expect(canTransitionMedia('attached', 'ready')).toBe(false);
  });

  it('throws conflict for illegal transitions', () => {
    expect(() => transitionMedia('attached', 'attached')).toThrow(AppError);
    expect(() => transitionMedia('requested', 'attached')).toThrow('This upload is already requested');
  });

  it('an unfinished upload is stale after 24 hours', () => {
    const created = new Date('2026-11-01T10:00:00Z');
    expect(isUnfinishedUploadStale(created, new Date('2026-11-02T10:00:00Z'))).toBe(false);
    expect(isUnfinishedUploadStale(created, new Date('2026-11-02T10:00:01Z'))).toBe(true);
  });
});
