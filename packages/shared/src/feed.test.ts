import { describe, expect, it } from 'vitest';
import { hotScore } from './feed';

describe('hotScore', () => {
  const t0 = new Date('2026-12-01T12:00:00Z');
  const hoursLater = (h: number) => new Date(t0.getTime() + h * 3_600_000);

  it('ranks more upvotes higher at the same age', () => {
    expect(hotScore(50, t0)).toBeGreaterThan(hotScore(5, t0));
  });

  it('ranks a newer post higher at the same upvotes, so old posts sink', () => {
    expect(hotScore(10, hoursLater(1))).toBeGreaterThan(hotScore(10, t0));
  });

  it('treats 10× the upvotes as worth 12.5 hours', () => {
    expect(hotScore(100, t0)).toBeCloseTo(hotScore(10, hoursLater(12.5)), 9);
  });

  it('gives 0 and 1 upvotes the same score', () => {
    expect(hotScore(0, t0)).toBe(hotScore(1, t0));
  });
});
