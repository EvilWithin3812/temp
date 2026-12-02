import { describe, expect, it } from 'vitest';
import { rideMember } from './explore';
import { rideChatMessage, sendRideChatInput } from './rideChat';

const base = { id: 'm1', rideId: 'r1', from: 'Asha', mine: false, sentAt: '2026-12-02T10:00:00.000Z' };

describe('ride group chat schemas', () => {
  it('accepts a text message and every event kind', () => {
    expect(rideChatMessage.safeParse({ ...base, kind: 'text', text: 'On my way' }).success).toBe(true);
    for (const kind of ['joined', 'left', 'removed', 'host'] as const) {
      expect(rideChatMessage.safeParse({ ...base, kind, text: null }).success).toBe(true);
    }
  });

  it('rejects unknown kinds', () => {
    expect(rideChatMessage.safeParse({ ...base, kind: 'kicked', text: null }).success).toBe(false);
  });

  it('trims and bounds what is sent', () => {
    expect(sendRideChatInput.safeParse({ text: '   ' }).success).toBe(false);
    expect(sendRideChatInput.parse({ text: '  hi ' }).text).toBe('hi');
    expect(sendRideChatInput.safeParse({ text: 'x'.repeat(1001) }).success).toBe(false);
  });

  it('a ride member carries a first name only (unknown keys are stripped)', () => {
    const parsed = rideMember.parse({ name: 'Asha', isOrganizer: false, isMe: false, requestId: 'q1', email: 'x@y' });
    expect(parsed).toEqual({ name: 'Asha', isOrganizer: false, isMe: false, requestId: 'q1' });
  });
});
