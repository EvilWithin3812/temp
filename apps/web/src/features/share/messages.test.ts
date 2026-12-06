import { afterEach, describe, expect, it } from 'vitest';
import type { Ride } from '@circle/shared';
import { gameMessage, listingMessage, lostMessage, rideMessage } from './messages';
import { sharedPath, shareUrl } from './shareUrl';

/** Campus time (IST): the message always says when it happens at Bennett. */
const local = (month: number, day: number, h: number, m: number) =>
  new Date(Date.UTC(2025, month - 1, day, h, m) - 330 * 60_000).toISOString();
const member = (name: string, isOrganizer = false) => ({ name, isOrganizer, isMe: false });

const ride = (patch: Partial<Ride> = {}) => ({
  direction: 'leaving' as const,
  destination: 'IGI Airport, T3',
  departAt: local(12, 6, 17, 30),
  seatsTotal: 4,
  members: [member('Aarav', true), member('Meera')],
  status: 'open' as const,
  ...patch,
});

describe('share messages', () => {
  const phoneZone = process.env.TZ;
  afterEach(() => {
    if (phoneZone === undefined) delete process.env.TZ;
    else process.env.TZ = phoneZone;
  });

  it('says campus time, whatever zone the phone is in', () => {
    // 11:30 PM on Sat 6 Dec at Bennett is still Sat 6 Dec 1:00 PM in New York, Sun 7 Dec 3:00 AM in Tokyo.
    const late = ride({ departAt: local(12, 6, 23, 30) });
    for (const zone of ['America/New_York', 'Asia/Tokyo', 'UTC']) {
      process.env.TZ = zone;
      expect(rideMessage(late)).toBe('Cab to IGI Airport, T3 · Sat 6 Dec 11:30 PM · 2 seats left on Cirxle');
    }
  });

  it('a ride: where, when and seats left, never who', () => {
    expect(rideMessage(ride())).toBe('Cab to IGI Airport, T3 · Sat 6 Dec 5:30 PM · 2 seats left on Cirxle');
    expect(rideMessage(ride({ members: [member('Aarav', true), member('Meera'), member('Dev')] }))).toBe(
      'Cab to IGI Airport, T3 · Sat 6 Dec 5:30 PM · 1 seat left on Cirxle',
    );
    expect(rideMessage(ride()).match(/Aarav|Meera/)).toBeNull();
  });

  it('a returning ride comes from the destination to campus', () => {
    expect(rideMessage(ride({ direction: 'returning', destination: 'Noida Sector 18' }))).toBe(
      'Cab from Noida Sector 18 to campus · Sat 6 Dec 5:30 PM · 2 seats left on Cirxle',
    );
  });

  it('a full ride says full', () => {
    expect(rideMessage(ride({ status: 'full' }))).toBe('Cab to IGI Airport, T3 · Sat 6 Dec 5:30 PM · full on Cirxle');
    expect(rideMessage(ride({ seatsTotal: 2 }))).toBe('Cab to IGI Airport, T3 · Sat 6 Dec 5:30 PM · full on Cirxle');
  });

  it('a game: sport, when and players needed (or full)', () => {
    const game = { sport: 'Badminton' as const, startsAt: local(12, 5, 19, 0), playersTotal: 4, playersIn: 3, status: 'recruiting' as const };
    expect(gameMessage(game)).toBe('Badminton · Fri 5 Dec 7:00 PM · need 1 player on Cirxle');
    expect(gameMessage({ ...game, playersIn: 1 })).toBe('Badminton · Fri 5 Dec 7:00 PM · need 3 players on Cirxle');
    expect(gameMessage({ ...game, playersIn: 4 })).toBe('Badminton · Fri 5 Dec 7:00 PM · full on Cirxle');
    expect(gameMessage({ ...game, status: 'full' })).toBe('Badminton · Fri 5 Dec 7:00 PM · full on Cirxle');
  });

  it('a listing: title and price, never the seller', () => {
    expect(listingMessage({ title: 'Study lamp + extension board', pricePaise: 35_000 })).toBe(
      'Study lamp + extension board · ₹350 on Cirxle Buy & Sell',
    );
    expect(listingMessage({ title: 'Mini fridge, 50 L', pricePaise: 450_000 })).toBe('Mini fridge, 50 L · ₹4,500 on Cirxle Buy & Sell');
  });

  it('a Lost & Found item: lost or found, what and where', () => {
    expect(lostMessage({ kind: 'lost', what: 'Black umbrella', where: 'Gym' })).toBe('Lost: Black umbrella · Gym on Cirxle');
    expect(lostMessage({ kind: 'found', what: 'Black earbuds case', where: 'Library stairs' })).toBe(
      'Found: Black earbuds case · Library stairs on Cirxle',
    );
  });
});

describe('share links', () => {
  it('builds /s/<kind>/<id> on this origin', () => {
    expect(shareUrl('ride', 'ride1', 'https://circle.example')).toBe('https://circle.example/s/ride/ride1');
    expect(shareUrl('game', 'm1', 'https://circle.example')).toBe('https://circle.example/s/game/m1');
    expect(shareUrl('sell', 's5', 'https://circle.example')).toBe('https://circle.example/s/sell/s5');
    expect(shareUrl('lost', 'a b/c')).toBe(`${window.location.origin}/s/lost/a%20b%2Fc`);
  });

  it('sends each kind to its place in the app', () => {
    expect(sharedPath('ride', 'ride1')).toBe('/rides/ride1');
    expect(sharedPath('game', 'm1')).toBe('/games/m1');
    expect(sharedPath('sell', 's5')).toBe('/explore/sell');
    expect(sharedPath('lost', 'l1')).toBe('/lost/l1');
    expect(sharedPath('post', 'p5')).toBe('/');
  });
});
