import { describe, expect, it } from 'vitest';
import type { Match, Ride } from '@circle/shared';
import { itemActionLabel, itemChatHref, itemHref, itemMeta, itemRole, itemRowMeta, itemTitle, mergePlanItems } from './planItems';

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

  it('a row opens its page; its chat button opens its group chat', () => {
    const [m] = mergePlanItems([], [match()]);
    expect(itemHref(m!)).toBe('/games/m3');
    expect(itemChatHref(m!)).toBe('/games/m3/chat');
    expect(itemActionLabel(m!)).toBe('Open game');
    const [r] = mergePlanItems([ride()], []);
    expect(itemHref(r!)).toBe('/rides/ride3');
    expect(itemChatHref(r!)).toBe('/rides/ride3/chat');
    expect(itemActionLabel(r!)).toBe('Open ride');
  });

  it('no chat button when I am not in the group chat', () => {
    expect(itemChatHref(mergePlanItems([ride({ inGroupChat: false })], [])[0]!)).toBeNull();
    expect(itemChatHref(mergePlanItems([], [match({ inGroupChat: false })])[0]!)).toBeNull();
  });

  it('says my part in it', () => {
    expect(itemRole(mergePlanItems([ride()], [])[0]!)).toBe('You host');
    expect(itemRole(mergePlanItems([ride({ isMine: false, myRequest: 'accepted' })], [])[0]!)).toBe("You're in");
    expect(itemRole(mergePlanItems([], [match()])[0]!)).toBe('You organize');
    expect(itemRole(mergePlanItems([], [match({ isMine: false, myRequest: 'accepted' })])[0]!)).toBe("You're playing");
    expect(itemRowMeta(mergePlanItems([ride()], [])[0]!, now)).toBe(`${day(3)} · 6:00 PM · You host`);
  });
});
