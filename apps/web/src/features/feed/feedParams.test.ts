import { describe, expect, it } from 'vitest';
import { feedHeading, parseFlair, parseSort } from './feedParams';

describe('feed params', () => {
  it('accepts known flairs only', () => {
    expect(parseFlair('food')).toBe('food');
    expect(parseFlair('nope')).toBe('all');
    expect(parseFlair(null)).toBe('all');
  });
  it('defaults to Hot', () => {
    expect(parseSort('new')).toBe('new');
    expect(parseSort(null)).toBe('hot');
    expect(parseSort('top')).toBe('hot');
  });
  it('names the heading after the flair', () => {
    expect(feedHeading('all')).toEqual({ title: 'Campus', sub: 'Everything' });
    expect(feedHeading('hostel')).toEqual({ title: 'Hostel', sub: 'Showing hostel' });
  });
});
