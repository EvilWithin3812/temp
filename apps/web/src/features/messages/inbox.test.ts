import { describe, expect, it } from 'vitest';
import type { Conversation, MatchChat, RideChat } from '@circle/shared';
import { mergeInbox } from './inbox';

const dm = (id: string, updatedAt: string, unread = 0): Conversation => ({
  id, subject: { kind: 'listing', id: 's', title: 'Lamp', pricePaise: 100, status: 'active' }, role: 'seller', other: { name: 'Riya' },
  lastMessage: null, unread, updatedAt, canReply: true,
});
const group = (rideId: string, updatedAt: string, unread = 0): RideChat => ({
  rideId, ride: { direction: 'leaving', destination: 'IGI', departAt: updatedAt, seatsTotal: 4, seatsTaken: 2, status: 'open' },
  members: [], amHost: false, lastMessage: null, unread, updatedAt, canSend: true,
});

describe('Messages inbox', () => {
  it('merges DMs and ride group chats, latest activity first', () => {
    const items = mergeInbox(
      [dm('a', '2026-11-29T10:00:00Z', 2), dm('b', '2026-11-29T08:00:00Z')],
      [group('r1', '2026-11-29T09:00:00Z', 1), group('r2', '2026-11-29T11:00:00Z')],
    );
    expect(items.map((i) => i.key)).toEqual(['ride:r2', 'dm:a', 'ride:r1', 'dm:b']);
    expect(items.reduce((n, i) => n + i.unread, 0)).toBe(3);
  });

  it('merges game group chats too, keyed apart from rides', () => {
    const game: MatchChat = {
      matchId: 'm3', match: { sport: 'Cricket', startsAt: '2026-11-30T10:00:00Z', playersTotal: 8, playersIn: 5, status: 'recruiting' },
      members: [], amOrganizer: true, lastMessage: null, unread: 2, updatedAt: '2026-11-29T12:00:00Z', canSend: true,
    };
    const items = mergeInbox([dm('a', '2026-11-29T10:00:00Z')], [group('r1', '2026-11-29T09:00:00Z')], [game]);
    expect(items.map((i) => i.key)).toEqual(['game:m3', 'dm:a', 'ride:r1']);
    expect(items.reduce((n, i) => n + i.unread, 0)).toBe(2);
  });
});
