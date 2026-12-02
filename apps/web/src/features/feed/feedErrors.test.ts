import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api';
import { feedErrorText } from './feedErrors';

describe('feedErrorText', () => {
  it("shows the server's rate-limit message, and the fallback for anything else", () => {
    expect(feedErrorText(new ApiError('rate_limited', 'Slow down a bit, try again in 4 minutes.'), 'Nope')).toBe(
      'Slow down a bit, try again in 4 minutes.',
    );
    expect(feedErrorText(new ApiError('forbidden', 'Only the author can delete this post.'), 'Nope')).toBe('Nope');
    expect(feedErrorText(new Error('boom'), 'Nope')).toBe('Nope');
  });
});
