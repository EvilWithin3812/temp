import { describe, expect, it } from 'vitest';
import { NOTIFICATION_GROUPS, NOTIFICATION_KINDS } from './notifications';
import { adminActivity, adminUser, STAT_METRICS, STAT_SECTIONS } from './stats';

describe('stats registry privacy', () => {
  it('only feed content counters may be split, and only by flair', () => {
    for (const [name, def] of Object.entries(STAT_METRICS)) {
      expect(Object.keys(def).sort(), name).toEqual(expect.arrayContaining(['label', 'section']));
      for (const key of Object.keys(def)) expect(['label', 'section', 'byFlair'], `${name}.${key}`).toContain(key);
      if ('byFlair' in def) expect(def.section, name).toBe('feed');
    }
  });

  it('names are unique, dotted and in a known section', () => {
    for (const [name, def] of Object.entries(STAT_METRICS)) {
      expect(name).toMatch(/^[a-z]+(\.[a-z_]+)+$/);
      expect(STAT_SECTIONS).toContain(def.section);
    }
  });

  it('an accounts-list row carries no content fields and no time of last activity', () => {
    const keys = Object.keys(adminUser.shape).sort();
    expect(keys).toEqual(['course', 'enrollment', 'joinedOn', 'kind', 'lastSeenOn', 'name', 'status', 'year']);
    expect(adminUser.safeParse({ name: 'A', enrollment: null, kind: 'staff', course: null, year: null, status: 'active', joinedOn: '2026-12-02', lastSeenOn: '2026-12-02' }).success).toBe(true);
  });

  it('activity numbers have no person dimension', () => {
    const totalKeys = Object.keys(adminActivity.shape.totals.element.shape).sort();
    expect(totalKeys).toEqual(['label', 'metric', 'previous', 'section', 'value']);
    expect(Object.keys(adminActivity.shape.flairs.element.shape).sort()).toEqual(['flair', 'n']);
  });
});


describe('notification groups', () => {
  it('every kind belongs to exactly one settings switch', () => {
    const grouped = Object.values(NOTIFICATION_GROUPS).flat();
    expect([...grouped].sort()).toEqual([...NOTIFICATION_KINDS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });
});
