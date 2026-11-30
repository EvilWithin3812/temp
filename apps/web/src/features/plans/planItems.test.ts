import { describe, expect, it } from 'vitest';
import type { Match, Ride } from '@circle/shared';
import { itemActionLabel, itemHref, itemIsMine, itemMeta, itemTitle, matchHref, mergePlanItems, rideHref } from './planItems';

const now = new Date(2026, 10, 29, 10, 0);
const iso = (d: number, h: number) => new Date(2026, 10, 29 + d, h, 0).toISOString();
const ride = (over: Partial<Ride> = {}): Ride => ({
  id: 'ride3', direction: 'leaving', destination: 'DLF Mall of India', departAt: iso(3, 18), seatsTotal: 4,
  members: [{ name: 'Kabir', isOrganizer: true }], status: 'open', isMine: true, myRequest: 'none', conversationId: null, ...over,
});
const match = (over: Partial<Match> = {}): Match => ({
  id: 'm3', sport: 'Cricket', startsAt: iso(3, 16), playersTotal: 8, playersIn: 5, status: 'recruiting',
  organizer: { name: 'Kabir' }, isMine: true, myRequest: 'none', conversationId: null, ...over,
});
const day = (d: number) => new Date(iso(d, 0)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

describe('plan items', () => {
  it('merges rides and matches by start time', () => {
    const items = mergePlanItems(
      [ride(), ride({ id: 'r0', destination: 'KP II Metro', departAt: iso(0, 18) })],
      [match()],
    );
    expect(items.map(itemTitle)).toEqual(['KP II Metro', 'Cricket', 'DLF Mall of India']);
  });

  it('shows "{in} of {total}" for a match and "{taken} of {total} seats" for a ride', () => {
    const [m] = mergePlanItems([], [match()]);
    expect(itemMeta(m!, now)).toBe(`${day(3)} · 4:00 PM · 5 of 8`);
    const [r] = mergePlanItems([ride({ members: [{ name: 'Kabir', isOrganizer: true }, { name: 'Riya', isOrganizer: false }] })], []);
    expect(itemMeta(r!, now)).toBe(`${day(3)} · 6:00 PM · 2 of 4 seats`);
  });

  it('sends the organizer to Messages and a player to the DM', () => {
    expect(matchHref(match())).toBe('/plans?tab=messages');
    expect(matchHref(match({ isMine: false, conversationId: 'dm9' }))).toBe('/messages/dm9');
  });

  it('sends the ride owner to Messages and a rider to the DM', () => {
    expect(rideHref(ride())).toBe('/plans?tab=messages');
    const theirs = ride({ isMine: false, myRequest: 'accepted', conversationId: 'dm7', members: [{ name: 'Aarav', isOrganizer: true }] });
    expect(rideHref(theirs)).toBe('/messages/dm7');
    const [item] = mergePlanItems([theirs], []);
    expect(itemHref(item!)).toBe('/messages/dm7');
    expect(itemIsMine(item!)).toBe(false);
    expect(itemActionLabel(item!)).toBe('Message Aarav');
    expect(itemActionLabel(mergePlanItems([ride()], [])[0]!)).toBe('See requests');
  });
});
