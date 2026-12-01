import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionReply, REPLY_TRANSITIONS, transitionReply } from './replyState';

describe('reply state machine', () => {
  it('only a published reply can be removed', () => {
    expect(REPLY_TRANSITIONS).toEqual({ published: ['removed'], removed: [] });
    expect(canTransitionReply('published', 'removed')).toBe(true);
    expect(canTransitionReply('removed', 'published')).toBe(false);
    expect(transitionReply('published', 'removed')).toBe('removed');
  });

  it('throws conflict for illegal transitions', () => {
    expect(() => transitionReply('removed', 'removed')).toThrow(AppError);
    expect(() => transitionReply('removed', 'published')).toThrow('This reply is already removed');
  });
});
