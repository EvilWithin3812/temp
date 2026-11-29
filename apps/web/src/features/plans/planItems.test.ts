import { describe, expect, it } from 'vitest';
import type { Match, Plan } from '@circle/shared';
import { itemMeta, itemTitle, matchHref, mergePlanItems } from './planItems';

const now = new Date(2026, 10, 29, 10, 0);
const iso = (d: number, h: number) => new Date(2026, 10, 29 + d, h, 0).toISOString();
const plan = (id: string, startsAt: string): Plan =>
  ({ id, kind: 'ride', refId: id, title: `${id} ride`, subtitle: 'Gate 2 · 2 of 4 seats', startsAt, unread: 0, muted: false, isOrganizer: false, chat: 'active' });
const match = (over: Partial<Match> = {}): Match => ({
  id: 'm3', sport: 'Cricket', startsAt: iso(3, 16), playersTotal: 8, playersIn: 5, status: 'recruiting',
  organizer: { name: 'Kabir' }, isMine: true, myRequest: 'none', conversationId: null, ...over,
});

describe('plan items', () => {
  it('merges rides and matches by start time', () => {
    const items = mergePlanItems([plan('late', iso(6, 5)), plan('soon', iso(0, 18))], [match()]);
    expect(items.map(itemTitle)).toEqual(['soon ride', 'Cricket', 'late ride']);
  });

  it('shows "{in} of {total}" for a match', () => {
    const [item] = mergePlanItems([], [match()]);
    expect(itemMeta(item!, now)).toBe(`${new Date(iso(3, 16)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · 4:00 PM · 5 of 8`);
  });

  it('sends the organizer to Messages and a player to the DM', () => {
    expect(matchHref(match())).toBe('/plans?tab=messages');
    expect(matchHref(match({ isMine: false, conversationId: 'dm9' }))).toBe('/messages/dm9');
  });
});
