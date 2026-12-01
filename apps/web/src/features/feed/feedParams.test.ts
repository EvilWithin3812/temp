import { describe, expect, it } from 'vitest';
import { feedHeading, parseFlair } from './feedParams';

describe('feed params', () => {
  it('accepts known flairs only', () => {
    expect(parseFlair('food')).toBe('food');
    expect(parseFlair('nope')).toBe('all');
    expect(parseFlair(null)).toBe('all');
  });
  it('names the heading after the flair', () => {
    expect(feedHeading('all')).toEqual({ title: 'Campus', sub: 'Everything · newest first' });
    expect(feedHeading('hostel')).toEqual({ title: 'Hostel', sub: 'Showing hostel' });
  });
});
