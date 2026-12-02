import { describe, expect, it } from 'vitest';
import type { Conversation } from '@circle/shared';
import { dmIntro, previewOf, readOnlyNotice, roleLabel, subjectLine } from './view';

// Sunday 29 November 2026, 10:00 local time.
const now = new Date(2026, 10, 29, 10, 0);
const listing: Conversation['subject'] = { kind: 'listing', id: 's5', title: 'Study lamp', pricePaise: 35000, status: 'active' };
const match: Conversation['subject'] = {
  kind: 'match', id: 'm1', sport: 'Badminton', startsAt: new Date(2026, 10, 29, 19, 0).toISOString(), playersTotal: 4, playersIn: 3,
  status: 'recruiting', request: null,
};

describe('messages view', () => {
  it('prefixes my own last message with "You:"', () => {
    expect(previewOf({ lastMessage: { text: 'Still there?', sentAt: '', mine: true } })).toBe('You: Still there?');
    expect(previewOf({ lastMessage: { text: 'Yes!', sentAt: '', mine: false } })).toBe('Yes!');
    expect(previewOf({ lastMessage: null })).toBe('No messages yet');
  });

  it('labels my role', () => {
    expect(roleLabel('seller')).toBe('Selling');
    expect(roleLabel('buyer')).toBe('Buying');
    expect(roleLabel('organizer')).toBe('Organizing');
    expect(roleLabel('player')).toBe('Playing');
  });

  it('describes the subject', () => {
    expect(subjectLine(listing, now)).toBe('Study lamp · ₹350');
    expect(subjectLine(match, now)).toBe('Badminton · Today 7:00 PM');
  });

  it('nudges the one who started the DM to say hi', () => {
    expect(dmIntro({ role: 'buyer', other: { name: 'Riya' }, subject: listing }, now)).toBe('Say hi to Riya and ask about the study lamp.');
    expect(dmIntro({ role: 'player', other: { name: 'Aarav' }, subject: match }, now)).toBe('Say hi to Aarav about Badminton on Today 7:00 PM.');
    expect(dmIntro({ role: 'organizer', other: { name: 'Riya' }, subject: match }, now)).toBe("Riya hasn't written yet.");
  });

  it('explains why a ride DM is read-only', () => {
    const ride = (status: 'open' | 'full' | 'closed' | 'cancelled', request: Extract<Conversation['subject'], { kind: 'ride' }>['request']): Conversation['subject'] => ({
      kind: 'ride', id: 'r', direction: 'leaving', destination: 'IGI', departAt: now.toISOString(), seatsTotal: 4, seatsTaken: 2, status, request,
    });
    expect(readOnlyNotice({ canReply: true, subject: ride('open', null) })).toBeNull();
    const game = { kind: 'match' as const, id: 'm1', sport: 'Badminton' as const, startsAt: '2026-11-29T13:30:00.000Z', playersTotal: 4, playersIn: 3, status: 'recruiting' as const, request: null };
    expect(readOnlyNotice({ canReply: false, subject: game })).toBe('This game has a new organizer. This chat is read-only now.');
    expect(readOnlyNotice({ canReply: true, subject: game })).toBeNull();
    expect(readOnlyNotice({ canReply: false, subject: ride('cancelled', null) })).toBe('This ride was cancelled. You can no longer message here.');
    expect(readOnlyNotice({ canReply: false, subject: ride('closed', { id: 's', status: 'declined' }) })).toBe('This ride is closed. Only riders in it can message.');
    expect(readOnlyNotice({ canReply: false, subject: ride('full', { id: 's', status: 'declined' }) })).toBe('This ride is full. Only riders in it can message.');
    // The DM's host left the ride: read-only for both sides.
    expect(readOnlyNotice({ canReply: false, subject: ride('open', { id: 's', status: 'accepted' }) })).toBe('The host left this ride, so this chat is read-only.');
    expect(readOnlyNotice({ canReply: false, subject: ride('full', { id: 's', status: 'declined', declinedBecauseHostLeft: true }) })).toBe('The host left this ride, so this chat is read-only.');
  });
});
