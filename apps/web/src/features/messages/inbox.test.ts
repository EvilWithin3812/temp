import { describe, expect, it } from 'vitest';
import type { Conversation } from '@circle/shared';
import { isRequestToMe, splitInbox } from './inbox';

const listing = (id: string, updatedAt: string): Conversation => ({
  id, subject: { kind: 'listing', id: 's', title: 'Lamp', pricePaise: 100, status: 'active' }, role: 'seller', other: { name: 'Riya' },
  lastMessage: null, unread: 0, updatedAt, canReply: true,
});
const rideDm = (id: string, updatedAt: string, role: Conversation['role'], status: 'requested' | 'accepted' | null): Conversation => ({
  id,
  subject: {
    kind: 'ride', id: 'r1', direction: 'leaving', destination: 'DLF Mall', departAt: updatedAt, seatsTotal: 4, seatsTaken: 1, status: 'open',
    request: status ? { id: 'q1', status, declinedBecauseFull: false } : null,
  },
  role, other: { name: 'Riya' }, lastMessage: null, unread: 1, updatedAt, canReply: true,
});

describe('Messages inbox', () => {
  it('a request is a ride or game DM where I host and they are still waiting', () => {
    expect(isRequestToMe(rideDm('a', '2026-11-29T10:00:00Z', 'organizer', 'requested'))).toBe(true);
    expect(isRequestToMe(rideDm('b', '2026-11-29T10:00:00Z', 'organizer', 'accepted'))).toBe(false);
    expect(isRequestToMe(rideDm('c', '2026-11-29T10:00:00Z', 'rider', 'requested'))).toBe(false); // my own request
    expect(isRequestToMe(listing('d', '2026-11-29T10:00:00Z'))).toBe(false);
  });

  it('splits requests to me from other chats, each latest first', () => {
    const inbox = splitInbox([
      listing('lamp', '2026-11-29T08:00:00Z'),
      rideDm('ask1', '2026-11-29T09:00:00Z', 'organizer', 'requested'),
      rideDm('mine', '2026-11-29T11:00:00Z', 'rider', 'requested'),
      rideDm('ask2', '2026-11-29T10:00:00Z', 'organizer', 'requested'),
    ]);
    expect(inbox.requests.map((c) => c.id)).toEqual(['ask2', 'ask1']);
    expect(inbox.chats.map((c) => c.id)).toEqual(['mine', 'lamp']);
  });
});
