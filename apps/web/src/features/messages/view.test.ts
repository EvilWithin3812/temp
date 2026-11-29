import { describe, expect, it } from 'vitest';
import type { Conversation } from '@circle/shared';
import { dmIntro, previewOf, roleLabel, subjectLine } from './view';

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
});
