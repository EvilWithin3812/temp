import { describe, expect, it } from 'vitest';
import type { JoinRequestStatus } from '@circle/shared';
import { requestBanner, type MatchSubject, type RideSubject } from './requestView';

const subject = (status: MatchSubject['status'], request: JoinRequestStatus | null): MatchSubject => ({
  kind: 'match', id: 'm1', sport: 'Badminton', startsAt: '2026-11-29T13:30:00.000Z', playersTotal: 4, playersIn: 3, status,
  request: request ? { id: 'jr1', status: request } : null,
});
const banner = (role: 'player' | 'organizer', status: MatchSubject['status'], request: JoinRequestStatus | null) =>
  requestBanner({ role, other: { name: 'Aarav' }, subject: subject(status, request) });

describe('request banner: player', () => {
  it('follows the request through its states', () => {
    expect(banner('player', 'recruiting', 'requested')).toEqual({ tone: 'pending', text: 'Request sent · waiting for Aarav', actions: ['withdraw'] });
    expect(banner('player', 'full', 'accepted')).toEqual({ tone: 'positive', text: "You're in", actions: [] });
    expect(banner('player', 'recruiting', 'declined')).toEqual({ tone: 'neutral', text: "Aarav couldn't take you this time", actions: ['ask_again'] });
    expect(banner('player', 'full', 'declined')?.actions).toEqual([]);
    expect(banner('player', 'recruiting', 'withdrawn')?.actions).toEqual(['ask_again']);
  });

  it('offers I\'m in only while recruiting when there is no request', () => {
    expect(banner('player', 'recruiting', null)?.actions).toEqual(['request']);
    expect(banner('player', 'full', null)).toBeNull();
  });
});

describe('request banner: organizer', () => {
  it('accepts or declines a pending request, decline only once full', () => {
    expect(banner('organizer', 'recruiting', 'requested')).toEqual({ tone: 'pending', text: 'Aarav asked to join', actions: ['accept', 'decline'] });
    expect(banner('organizer', 'full', 'requested')?.actions).toEqual(['decline']);
  });

  it('shows the outcome without actions', () => {
    expect(banner('organizer', 'recruiting', 'accepted')?.text).toBe('You accepted Aarav');
    expect(banner('organizer', 'recruiting', 'declined')?.text).toBe('You declined Aarav');
    expect(banner('organizer', 'recruiting', 'withdrawn')?.text).toBe('Aarav withdrew their request');
    expect(banner('organizer', 'recruiting', null)).toBeNull();
  });
});

describe('request banner: ride (leaving)', () => {
  const NOW = new Date('2026-11-29T10:00:00.000Z');
  const ride = (status: RideSubject['status'], request: JoinRequestStatus | null, departAt = '2026-11-30T05:30:00.000Z'): RideSubject => ({
    kind: 'ride', id: 'r1', direction: 'leaving', destination: 'IGI Airport, T3', departAt, seatsTotal: 4, seatsTaken: 2, status,
    request: request ? { id: 'sr1', status: request } : null,
  });
  const rideBanner = (role: 'rider' | 'organizer', subject: RideSubject) =>
    requestBanner({ role, other: { name: 'Aarav' }, subject }, NOW);

  it('offers Leave ride to an accepted rider before departure, not after or once cancelled', () => {
    expect(rideBanner('rider', ride('open', 'accepted'))).toEqual({ tone: 'positive', text: "You're in", actions: ['leave'] });
    expect(rideBanner('rider', ride('full', 'accepted'))?.actions).toEqual(['leave']);
    expect(rideBanner('rider', ride('closed', 'accepted'))?.actions).toEqual(['leave']);
    expect(rideBanner('rider', ride('open', 'accepted', '2026-11-29T09:00:00.000Z'))?.actions).toEqual([]);
    expect(rideBanner('rider', ride('cancelled', 'accepted'))?.actions).toEqual([]);
    expect(rideBanner('rider', ride('completed', 'accepted'))?.actions).toEqual([]);
  });

  it('rider: You left this ride, with Ask again only while open', () => {
    expect(rideBanner('rider', ride('open', 'left'))).toEqual({ tone: 'neutral', text: 'You left this ride', actions: ['ask_again'] });
    expect(rideBanner('rider', ride('full', 'left'))).toEqual({ tone: 'neutral', text: 'You left this ride', actions: [] });
    expect(rideBanner('rider', ride('closed', 'left'))?.actions).toEqual([]);
  });

  it('owner: {name} left the ride, no actions', () => {
    expect(rideBanner('organizer', ride('open', 'left'))).toEqual({ tone: 'neutral', text: 'Aarav left the ride', actions: [] });
    expect(rideBanner('organizer', ride('open', 'accepted'))?.actions).toEqual([]);
  });

  it('host left while I was waiting: ask the new host (while open)', () => {
    const hostLeft = (status: RideSubject['status']): RideSubject => ({ ...ride(status, 'declined'), request: { id: 'sr1', status: 'declined', declinedBecauseHostLeft: true } });
    expect(rideBanner('rider', hostLeft('open'))).toEqual({ tone: 'neutral', text: 'The host left this ride. Ask the new host for a seat.', actions: ['ask_new_host'] });
    expect(rideBanner('rider', hostLeft('full'))?.actions).toEqual([]);
    expect(rideBanner('organizer', hostLeft('open'))?.text).toBe('You left the ride before answering Aarav');
  });

  it('removed is final; promoted shows the new host', () => {
    expect(rideBanner('rider', ride('open', 'removed'))).toEqual({ tone: 'neutral', text: 'The host removed you from this ride', actions: [] });
    expect(rideBanner('organizer', ride('open', 'removed'))?.text).toBe('You removed Aarav from the ride');
    expect(rideBanner('organizer', ride('open', 'promoted'))?.text).toBe('Aarav is now the host');
    expect(rideBanner('rider', ride('open', 'promoted'))?.actions).toEqual([]);
  });
});

describe('request banner: game (leaving, removed, organizer hand-over)', () => {
  const NOW = new Date('2026-11-29T10:00:00.000Z');
  const game = (status: MatchSubject['status'], request: MatchSubject['request'], startsAt = '2026-11-29T13:30:00.000Z'): MatchSubject => ({
    kind: 'match', id: 'm1', sport: 'Badminton', startsAt, playersTotal: 4, playersIn: 3, status, request,
  });
  const gameBanner = (role: 'player' | 'organizer', subject: MatchSubject) => requestBanner({ role, other: { name: 'Aarav' }, subject }, NOW);
  const req = (status: JoinRequestStatus, extra = {}) => ({ id: 'jr1', status, ...extra });

  it('offers Leave to an accepted player before the start only', () => {
    expect(gameBanner('player', game('recruiting', req('accepted')))).toEqual({ tone: 'positive', text: "You're in", actions: ['leave'] });
    expect(gameBanner('player', game('full', req('accepted')))?.actions).toEqual(['leave']);
    expect(gameBanner('player', game('full', req('accepted'), '2026-11-29T09:00:00.000Z'))?.actions).toEqual([]);
    expect(gameBanner('player', game('played', req('accepted')))?.actions).toEqual([]);
  });

  it('words left, removed and the new organizer for a game', () => {
    expect(gameBanner('player', game('recruiting', req('left')))).toEqual({ tone: 'neutral', text: 'You left this game', actions: ['ask_again'] });
    expect(gameBanner('player', game('recruiting', req('removed')))).toEqual({ tone: 'neutral', text: 'The organizer removed you from this game', actions: [] });
    expect(gameBanner('player', game('recruiting', req('promoted')))?.text).toBe("You're the organizer of this game now");
    expect(gameBanner('organizer', game('recruiting', req('left')))?.text).toBe('Aarav left the game');
    expect(gameBanner('organizer', game('recruiting', req('removed')))?.text).toBe('You removed Aarav from the game');
    expect(gameBanner('organizer', game('recruiting', req('promoted')))?.text).toBe('Aarav is now the organizer');
  });

  it('organizer left while I was waiting: ask the new organizer (while recruiting)', () => {
    const left = (status: MatchSubject['status']) => game(status, req('declined', { declinedBecauseHostLeft: true }));
    expect(gameBanner('player', left('recruiting'))).toEqual({
      tone: 'neutral', text: 'The organizer left. Ask again to join with the new organizer.', actions: ['ask_new_host'],
    });
    expect(gameBanner('player', left('full'))?.actions).toEqual([]);
    expect(gameBanner('organizer', left('recruiting'))?.text).toBe('You left the game before answering Aarav');
  });
});
