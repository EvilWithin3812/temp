import { describe, expect, it } from 'vitest';
import type { RideChatMessage } from '@circle/shared';
import { chatPreview, chatReadOnlyNotice, chatSubtitle, emptyChatText, eventText } from './view';

const line = (over: Partial<RideChatMessage>): RideChatMessage => ({
  id: 'm', rideId: 'r', kind: 'text', from: 'Asha', mine: false, text: null, sentAt: '2026-11-29T10:00:00.000Z', ...over,
});

describe('ride group chat view', () => {
  it('words events by first name, or "You" when they are about me', () => {
    expect(eventText(line({ kind: 'joined' }))).toBe('Asha joined');
    expect(eventText(line({ kind: 'left', from: 'Rahul' }))).toBe('Rahul left');
    expect(eventText(line({ kind: 'removed', from: 'Karan' }))).toBe('Karan was removed');
    expect(eventText(line({ kind: 'host' }))).toBe('Asha is now the host');
    expect(eventText(line({ kind: 'joined', mine: true }))).toBe('You joined');
    expect(eventText(line({ kind: 'removed', mine: true }))).toBe('You were removed');
    expect(eventText(line({ kind: 'host', mine: true }))).toBe('You are now the host');
  });

  it('previews the last line with who said it', () => {
    expect(chatPreview({ lastMessage: line({ text: 'on my way' }) })).toBe('Asha: on my way');
    expect(chatPreview({ lastMessage: line({ text: 'sure', mine: true }) })).toBe('You: sure');
    expect(chatPreview({ lastMessage: line({ kind: 'joined', from: 'Dev' }) })).toBe('Dev joined');
    expect(chatPreview({ lastMessage: null })).toBe('No messages yet');
  });

  it('subtitles the chat with the time and everyone in it', () => {
    const now = new Date(2026, 10, 29, 10, 0);
    const chat = {
      ride: { direction: 'leaving' as const, destination: 'IGI', departAt: new Date(2026, 10, 29, 19, 0).toISOString(), seatsTotal: 4, seatsTaken: 2, status: 'open' as const },
      members: [{ name: 'Asha', isOrganizer: true, isMe: false }, { name: 'Kabir', isOrganizer: false, isMe: true }],
    };
    expect(chatSubtitle(chat, now)).toBe('Today 7:00 PM · Asha, Kabir');
    expect(emptyChatText({ members: chat.members.slice(0, 1) })).toBe('No one has joined yet. Riders you accept join this chat.');
    expect(emptyChatText(chat)).toBe('Say hi to everyone in this ride.');
  });

  it('goes read-only once the ride has left', () => {
    expect(chatReadOnlyNotice({ canSend: true })).toBeNull();
    expect(chatReadOnlyNotice({ canSend: false })).toBe('This ride has left. The chat is read-only now.');
  });
});
