import { describe, expect, it } from 'vitest';
import type { PlanMember, Ride } from '@circle/shared';
import { matchesDestination, matchesWhen } from './filters';
import { matchAction, needLabel } from './matchView';
import { longDate, memberMeta, ordinal, rideAction, rideHeading, rideTimeLine, seatsLeftLabel, seatStatusLabel, shortDay, splitClock } from './rideView';
import { parseSection } from './sections';

// Sunday 29 November 2026, 10:00 local time.
const now = new Date(2026, 10, 29, 10, 0);
const iso = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m, d, h, min).toISOString();
const member = (over: Partial<PlanMember> = {}): PlanMember => ({ memberId: 'm', displayName: 'Aarav', isOrganizer: false, ...over });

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
    seatsTotal: 4, members: [member({ isOrganizer: true }), member()], status: 'open', joinedByMe: false, ...over,
  });

  it('derives the one action a student has', () => {
    expect(rideAction(ride())).toBe('join');
    expect(rideAction(ride({ status: 'full' }))).toBe('full');
    expect(rideAction(ride({ status: 'closed' }))).toBe('closed');
    expect(rideAction(ride({ status: 'completed' }))).toBe('completed');
    expect(rideAction(ride({ joinedByMe: true, status: 'full' }))).toBe('open_chat');
    expect(rideAction(ride({ joinedByMe: true, status: 'cancelled' }))).toBe('cancelled');
  });

  it('labels seats', () => {
    expect(seatsLeftLabel(ride())).toBe('2 seats left');
    expect(seatsLeftLabel(ride({ seatsTotal: 3 }))).toBe('1 seat left');
    expect(seatsLeftLabel(ride({ seatsTotal: 2 }))).toBe('No seats left');
    expect(seatStatusLabel(ride())).toBe('2 left');
    expect(seatStatusLabel(ride({ status: 'full' }))).toBe('Full');
    expect(seatStatusLabel(ride({ status: 'closed' }))).toBe('Closed');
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

  it('shows only the profile fields a member allows', () => {
    expect(memberMeta(member({ course: 'CSE', year: 3, isOrganizer: true }))).toBe('CSE · 3rd year · organizer');
    expect(memberMeta(member({ year: 2 }))).toBe('2nd year');
    expect(memberMeta(member())).toBe('');
    expect([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st']);
  });
});

describe('match view', () => {
  type A = Parameters<typeof matchAction>[0];
  const act = (status: A['status'], myRequest: A['myRequest'], isMine = false) => matchAction({ status, myRequest, isMine });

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
});
