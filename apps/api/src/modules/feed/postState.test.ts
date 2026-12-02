import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { canTransitionPost, POST_TRANSITIONS, transitionPost } from './postState';

describe('post state machine', () => {
  it('only a published post can be removed', () => {
    expect(POST_TRANSITIONS).toEqual({ published: ['removed'], removed: [] });
    expect(canTransitionPost('published', 'removed')).toBe(true);
    expect(canTransitionPost('removed', 'published')).toBe(false);
    expect(transitionPost('published', 'removed')).toBe('removed');
  });

  it('throws conflict for illegal transitions', () => {
    expect(() => transitionPost('removed', 'removed')).toThrow(AppError);
    expect(() => transitionPost('removed', 'published')).toThrow('This post is already removed');
  });
});
