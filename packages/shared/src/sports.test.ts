import { describe, expect, it } from 'vitest';
import { compareMatches, playersNeeded } from './sports';

describe('sports rules', () => {
  it('counts the spots still open', () => {
    expect(playersNeeded({ playersTotal: 4, playersIn: 3 })).toBe(1);
    expect(playersNeeded({ playersTotal: 4, playersIn: 4 })).toBe(0);
  });
  it('sorts recruiting matches first, soonest first, and full ones last', () => {
    const list = [
      { id: 'full-early', status: 'full' as const, startsAt: '2026-12-01T08:00:00Z' },
      { id: 'open-late', status: 'recruiting' as const, startsAt: '2026-12-03T08:00:00Z' },
      { id: 'open-early', status: 'recruiting' as const, startsAt: '2026-12-02T08:00:00Z' },
    ];
    expect([...list].sort(compareMatches).map((m) => m.id)).toEqual(['open-early', 'open-late', 'full-early']);
  });
});
