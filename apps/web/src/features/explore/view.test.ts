import { describe, expect, it } from 'vitest';
import type { Ride, RideMember } from '@circle/shared';
import { matchesDestination, matchesWhen } from './filters';
import { canLeaveMatch, gameChatPath, gamePath, guestsLabel, matchAction, matchNotice, needLabel, nextOrganizerName } from './matchView';
import {
  canLeaveRide, isRideFull, longDate, nextHostName, ownerName, rideAction, rideChatPath, rideHeading, rideNotice, rideTimeLine, seatCount, seatsLeftLabel, seatStatusLabel, shortDay, splitClock,
} from './rideView';
import { parseSection } from './sections';

// Sunday 29 November 2026, 10:00 local time.
const now = new Date(2026, 10, 29, 10, 0);
const iso = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m, d, h, min).toISOString();
const member = (over: Partial<RideMember> = {}): RideMember => ({ name: 'Meera', isOrganizer: false, isMe: false, ...over });

describe('explore sections', () => {
  it('defaults to rides and rejects unknown sections', () => {
    expect(parseSection(undefined)?.id).toBe('rides');
    expect(parseSection('sell')?.create).toBe('sell');
    expect(parseSection('sports')?.create).toBe('match');
    expect(parseSection('hangouts')).toBeNull();
  });
});

describe('explore filters', () => {
  it('filters by when', () => {
    expect(matchesWhen(iso(2026, 10, 29, 22), 'today', now)).toBe(true);
    expect(matchesWhen(iso(2026, 10, 30), 'tomorrow', now)).toBe(true);
    expect(matchesWhen(iso(2026, 10, 30), 'today', now)).toBe(false);
    // Today is a Sunday, so "this weekend" is today plus next Saturday/Sunday within the week.
    expect(matchesWhen(iso(2026, 10, 29), 'weekend', now)).toBe(true);
    expect(matchesWhen(iso(2026, 11, 5), 'weekend', now)).toBe(true);
    expect(matchesWhen(iso(2026, 11, 2), 'weekend', now)).toBe(false);
    expect(matchesWhen(iso(2026, 11, 12), 'weekend', now)).toBe(false);
    expect(matchesWhen(iso(2027, 0, 1), 'any', now)).toBe(true);
  });

  it('filters by destination area', () => {
    expect(matchesDestination('IGI Airport, T3', 'airport')).toBe(true);
    expect(matchesDestination('Knowledge Park II Metro', 'metro')).toBe(true);
    expect(matchesDestination('Knowledge Park II Metro', 'noida')).toBe(true);
    expect(matchesDestination('New Delhi Railway Stn', 'delhi')).toBe(true);
    expect(matchesDestination('DLF Mall of India', 'noida')).toBe(true);
    expect(matchesDestination('DLF Mall of India', 'delhi')).toBe(false);
    expect(matchesDestination('Anywhere at all', 'all')).toBe(true);
  });
});

describe('ride view', () => {
  const ride = (over: Partial<Ride> = {}): Ride => ({
    id: 'r', direction: 'leaving', destination: 'IGI Airport, T3', departAt: iso(2026, 11, 5, 5, 30), windowEnd: iso(2026, 11, 5, 6, 0),
    seatsTotal: 4, members: [member({ name: 'Aarav', isOrganizer: true }), member()], status: 'open',
    isMine: false, myRequest: 'none', conversationId: null, inGroupChat: false, ...over,
  });
  type A = Parameters<typeof rideAction>[0];
  const LATER = '2099-01-01T00:00:00.000Z';
  const act = (status: A['status'], myRequest: A['myRequest'], isMine = false) => rideAction({ status, myRequest, isMine, departAt: LATER });

  it('a ride whose time has passed has left for anyone not in it: no Ask for a seat, and the page says so', () => {
    const now = new Date('2026-12-06T12:00:00.000Z');
    const past = { departAt: '2026-12-06T11:59:00.000Z' };
    expect(rideAction({ ...past, status: 'open', myRequest: 'none', isMine: false }, now)).toBe('completed');
    expect(rideAction({ ...past, status: 'full', myRequest: 'declined', isMine: false }, now)).toBe('completed');
    expect(rideAction({ ...past, status: 'open', myRequest: 'accepted', isMine: false }, now)).toBe('accepted');
    expect(rideAction({ ...past, status: 'open', myRequest: 'none', isMine: true }, now)).toBe('yours');
    expect(rideNotice({ ...past, status: 'open', myRequest: 'none', isMine: false }, now)).toBe('This ride has already left.');
    expect(rideNotice({ departAt: LATER, status: 'full', myRequest: 'none', isMine: false }, now)).toBe('This ride is full. Every seat is taken.');
    expect(rideNotice({ departAt: LATER, status: 'cancelled', myRequest: 'none', isMine: false }, now)).toBe('This ride was cancelled.');
    expect(rideNotice({ departAt: LATER, status: 'open', myRequest: 'none', isMine: false }, now)).toBeNull();
    expect(rideNotice({ departAt: LATER, status: 'full', myRequest: 'accepted', isMine: false }, now)).toBeNull();
  });

  it('my own ride is "yours" while it is on', () => {
    expect(act('open', 'none', true)).toBe('yours');
    expect(act('full', 'none', true)).toBe('yours');
    expect(act('closed', 'none', true)).toBe('yours');
    expect(act('completed', 'none', true)).toBe('completed');
    expect(act('cancelled', 'none', true)).toBe('cancelled');
  });

  it('offers Ask for a seat only while open, also after a decline', () => {
    expect(act('open', 'none')).toBe('request');
    expect(act('open', 'declined')).toBe('request');
  });

  it('opens the DM once I have asked or am in', () => {
    expect(act('open', 'requested')).toBe('requested');
    expect(act('closed', 'requested')).toBe('requested');
    expect(act('open', 'accepted')).toBe('accepted');
    expect(act('full', 'accepted')).toBe('accepted');
  });

  it('a full ride I am not in has no way to contact the owner', () => {
    expect(act('full', 'none')).toBe('full');
    expect(act('full', 'declined')).toBe('full');
  });

  it('closed, cancelled and completed rides are muted labels', () => {
    expect(act('closed', 'none')).toBe('closed');
    expect(act('closed', 'declined')).toBe('closed');
    expect(act('cancelled', 'accepted')).toBe('cancelled');
    expect(act('completed', 'accepted')).toBe('completed');
  });

  it('labels seats: the owner counts as one', () => {
    expect(seatsLeftLabel(seatCount(ride()))).toBe('2 seats left');
    expect(seatsLeftLabel(seatCount(ride({ seatsTotal: 3 })))).toBe('1 seat left');
    expect(seatsLeftLabel(seatCount(ride({ seatsTotal: 2 })))).toBe('No seats left');
    expect(seatsLeftLabel({ seatsTotal: 4, seatsTaken: 2, status: 'full' })).toBe('No seats left');
    expect(seatStatusLabel(seatCount(ride()))).toBe('2 left');
    expect(seatStatusLabel(seatCount(ride({ status: 'full' })))).toBe('Full');
    expect(seatStatusLabel(seatCount(ride({ status: 'closed' })))).toBe('Closed');
    expect(seatStatusLabel(seatCount(ride({ status: 'completed' })))).toBe('Left');
    expect(isRideFull({ seatsTotal: 2, seatsTaken: 2, status: 'open' })).toBe(true);
  });

  it('names the owner by first name', () => {
    expect(ownerName(ride())).toBe('Aarav');
  });

  it('a removed rider sees "removed" (never Ask for a seat), unless the ride is over', () => {
    expect(act('open', 'removed')).toBe('removed');
    expect(act('full', 'removed')).toBe('removed');
    expect(act('closed', 'removed')).toBe('removed');
    expect(act('cancelled', 'removed')).toBe('cancelled');
  });

  it('the host and accepted riders can leave before departure; the host hands over to members[1]', () => {
    const NOW = new Date(2026, 10, 29, 10, 0);
    const later = iso(2026, 11, 5, 5, 30);
    expect(canLeaveRide({ status: 'open', departAt: later, inRide: true }, NOW)).toBe(true);
    expect(canLeaveRide({ status: 'closed', departAt: later, inRide: true }, NOW)).toBe(true);
    expect(canLeaveRide({ status: 'open', departAt: later, inRide: false }, NOW)).toBe(false);
    expect(canLeaveRide({ status: 'open', departAt: iso(2026, 10, 29, 9), inRide: true }, NOW)).toBe(false);
    expect(canLeaveRide({ status: 'cancelled', departAt: later, inRide: true }, NOW)).toBe(false);
    expect(nextHostName(ride())).toBe('Meera');
    expect(nextHostName(ride({ members: [member({ name: 'Aarav', isOrganizer: true })] }))).toBeNull();
    expect(rideChatPath('ride 5')).toBe('/rides/ride%205/chat');
  });

  it('formats time-first labels', () => {
    expect(splitClock(iso(2026, 11, 5, 5, 30))).toEqual({ time: '5:30', ampm: 'AM' });
    expect(shortDay(iso(2026, 10, 29), now)).toBe('Today');
    expect(shortDay(iso(2026, 10, 30), now)).toBe('Tomorrow');
    expect(shortDay(iso(2026, 11, 5), now)).toBe('Sat 5');
    expect(longDate(iso(2026, 11, 5))).toBe('Sat, 5 December');
  });

  it('describes direction and timing', () => {
    expect(rideHeading(ride())).toBe('To IGI Airport, T3');
    expect(rideHeading(ride({ direction: 'returning' }))).toBe('From IGI Airport, T3');
    expect(rideTimeLine(ride())).toBe('Leaving campus between 5:30 and 6:00');
    expect(rideTimeLine(ride({ windowEnd: undefined }))).toBe('Leaving campus at 5:30 AM');
    expect(rideTimeLine(ride({ direction: 'returning', windowEnd: undefined }))).toBe('Leaving IGI Airport, T3 at 5:30 AM');
  });
});

describe('match view', () => {
  type A = Parameters<typeof matchAction>[0];
  const LATER = '2099-01-01T00:00:00.000Z';
  const act = (status: A['status'], myRequest: A['myRequest'], isMine = false) => matchAction({ status, myRequest, isMine, startsAt: LATER });

  it('a game whose time has passed has started for anyone not in it, and the page says so; a full one says full', () => {
    const now = new Date('2026-12-06T12:00:00.000Z');
    const past = { startsAt: '2026-12-06T11:59:00.000Z' };
    expect(matchAction({ ...past, status: 'recruiting', myRequest: 'none', isMine: false }, now)).toBe('played');
    expect(matchAction({ ...past, status: 'recruiting', myRequest: 'declined', isMine: false }, now)).toBe('played');
    expect(matchAction({ ...past, status: 'recruiting', myRequest: 'accepted', isMine: false }, now)).toBe('accepted');
    expect(matchNotice({ ...past, status: 'recruiting', myRequest: 'none', isMine: false }, now)).toBe('This game has already started.');
    expect(matchNotice({ startsAt: LATER, status: 'full', myRequest: 'none', isMine: false }, now)).toBe('This game is full. Every spot is taken.');
    expect(matchNotice({ startsAt: LATER, status: 'recruiting', myRequest: 'none', isMine: false }, now)).toBeNull();
  });

  it('my own match is "yours" while it is on', () => {
    expect(act('recruiting', 'none', true)).toBe('yours');
    expect(act('full', 'none', true)).toBe('yours');
    expect(act('played', 'none', true)).toBe('played');
    expect(act('cancelled', 'none', true)).toBe('cancelled');
  });

  it('derives the player actions from the request and the match status', () => {
    expect(act('recruiting', 'none')).toBe('join');
    expect(act('recruiting', 'requested')).toBe('requested');
    expect(act('full', 'requested')).toBe('requested');
    expect(act('recruiting', 'accepted')).toBe('accepted');
    expect(act('full', 'accepted')).toBe('accepted');
    expect(act('recruiting', 'declined')).toBe('ask_again');
    expect(act('full', 'declined')).toBe('message');
    expect(act('full', 'none')).toBe('message');
    expect(act('played', 'accepted')).toBe('played');
    expect(act('cancelled', 'requested')).toBe('cancelled');
  });

  it('shows Need N, or Full', () => {
    expect(needLabel({ playersTotal: 4, playersIn: 2, status: 'recruiting' })).toBe('Need 2');
    expect(needLabel({ playersTotal: 4, playersIn: 4, status: 'full' })).toBe('Full');
    expect(needLabel({ playersTotal: 4, playersIn: 3, status: 'full' })).toBe('Full');
  });

  it('a removed player is removed for good (until the game is over)', () => {
    expect(act('recruiting', 'removed')).toBe('removed');
    expect(act('full', 'removed')).toBe('removed');
    expect(act('cancelled', 'removed')).toBe('cancelled');
  });

  it('leaving: only while in it, recruiting or full, before the start', () => {
    const now = new Date('2026-11-29T10:00:00.000Z');
    const later = '2026-11-29T12:00:00.000Z';
    expect(canLeaveMatch({ status: 'recruiting', startsAt: later, inGame: true }, now)).toBe(true);
    expect(canLeaveMatch({ status: 'full', startsAt: later, inGame: true }, now)).toBe(true);
    expect(canLeaveMatch({ status: 'recruiting', startsAt: later, inGame: false }, now)).toBe(false);
    expect(canLeaveMatch({ status: 'recruiting', startsAt: '2026-11-29T09:00:00.000Z', inGame: true }, now)).toBe(false);
    expect(canLeaveMatch({ status: 'cancelled', startsAt: later, inGame: true }, now)).toBe(false);
    expect(canLeaveMatch({ status: 'played', startsAt: later, inGame: true }, now)).toBe(false);
  });

  it('names the next organizer, guests and the game paths', () => {
    const org = { name: 'Kabir', isOrganizer: true, isMe: true };
    expect(nextOrganizerName({ members: [org, { name: 'Dev', isOrganizer: false, isMe: false }] })).toBe('Dev');
    expect(nextOrganizerName({ members: [org] })).toBeNull();
    expect(guestsLabel(0)).toBe('');
    expect(guestsLabel(1)).toBe('+1 friend');
    expect(guestsLabel(3)).toBe('+3 friends');
    expect(gamePath('m3')).toBe('/games/m3');
    expect(gameChatPath('m3')).toBe('/games/m3/chat');
  });
});
