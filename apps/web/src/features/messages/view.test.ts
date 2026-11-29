import { describe, expect, it } from 'vitest';
import { previewOf, roleLabel } from './view';

describe('messages view', () => {
  it('prefixes my own last message with "You:"', () => {
    expect(previewOf({ lastMessage: { text: 'Still there?', sentAt: '', mine: true } })).toBe('You: Still there?');
    expect(previewOf({ lastMessage: { text: 'Yes!', sentAt: '', mine: false } })).toBe('Yes!');
    expect(previewOf({ lastMessage: null })).toBe('No messages yet');
  });

  it('labels my role on the listing', () => {
    expect(roleLabel('seller')).toBe('Selling');
    expect(roleLabel('buyer')).toBe('Buying');
  });
});
