import { describe, expect, it } from 'vitest';
import { feedHeading, parseTopic } from './feedParams';

describe('feed params', () => {
  it('accepts known topics only', () => {
    expect(parseTopic('food')).toBe('food');
    expect(parseTopic('nope')).toBe('all');
    expect(parseTopic(null)).toBe('all');
  });
  it('names the heading after the topic', () => {
    expect(feedHeading('all')).toEqual({ title: 'Campus', sub: 'Everything · newest first' });
    expect(feedHeading('hostel')).toEqual({ title: 'Hostel life', sub: 'Showing hostel life' });
  });
});
