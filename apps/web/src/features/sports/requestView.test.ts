import { describe, expect, it } from 'vitest';
import type { JoinRequestStatus } from '@circle/shared';
import { requestBanner, type MatchSubject } from './requestView';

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
