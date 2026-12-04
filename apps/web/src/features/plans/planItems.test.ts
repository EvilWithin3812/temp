import { describe, expect, it } from 'vitest';
import type { Match, Ride } from '@circle/shared';
import { itemActionLabel, itemHref, itemIsMine, itemMeta, itemTitle, matchHref, mergePlanItems, rideHref } from './planItems';

const now = new Date(2026, 10, 29, 10, 0);
const iso = (d: number, h: number) => new Date(2026, 10, 29 + d, h, 0).toISOString();
const ride = (over: Partial<Ride> = {}): Ride => ({
  id: 'ride3', direction: 'leaving', destination: 'DLF Mall of India', departAt: iso(3, 18), seatsTotal: 4,
  members: [{ name: 'Kabir', isOrganizer: true, isMe: true }], status: 'open', isMine: true, myRequest: 'none', conversationId: null, inGroupChat: true, ...over,
});
const match = (over: Partial<Match> = {}): Match => ({
  id: 'm3', sport: 'Cricket', startsAt: iso(3, 16), playersTotal: 8, playersIn: 5, status: 'recruiting',
  organizer: { name: 'Kabir' }, members: [{ name: 'Kabir', isOrganizer: true, isMe: true }], guests: 4, isMine: true, myRequest: 'none',
  conversationId: null, inGroupChat: true, ...over,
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
    const [r] = mergePlanItems([ride({ members: [{ name: 'Kabir', isOrganizer: true, isMe: true }, { name: 'Riya', isOrganizer: false, isMe: false }] })], []);
    expect(itemMeta(r!, now)).toBe(`${day(3)} · 6:00 PM · 2 of 4 seats`);
  });

  it('a match opens its game page, for the organizer and players alike', () => {
    expect(matchHref(match())).toBe('/games/m3');
    expect(matchHref(match({ isMine: false, myRequest: 'accepted', conversationId: 'dm9' }))).toBe('/games/m3');
    expect(itemActionLabel(mergePlanItems([], [match()])[0]!)).toBe('Open game');
  });

  it('a ride I am in (host or rider) opens its group chat', () => {
    expect(rideHref(ride())).toBe('/rides/ride3/chat');
    const theirs = ride({ isMine: false, myRequest: 'accepted', conversationId: 'dm7', members: [{ name: 'Aarav', isOrganizer: true, isMe: false }] });
    expect(rideHref(theirs)).toBe('/rides/ride3/chat');
    const [item] = mergePlanItems([theirs], []);
    expect(itemHref(item!)).toBe('/rides/ride3/chat');
    expect(itemIsMine(item!)).toBe(false);
    expect(itemActionLabel(item!)).toBe('Open group chat');
    expect(itemActionLabel(mergePlanItems([ride()], [])[0]!)).toBe('Open group chat');
  });

  it('outside the group chat, a ride falls back to the DM with the host or my requests', () => {
    expect(rideHref(ride({ inGroupChat: false }))).toBe('/plans?tab=messages');
    expect(rideHref(ride({ inGroupChat: false, isMine: false, conversationId: 'dm7' }))).toBe('/messages/dm7');
  });
});
