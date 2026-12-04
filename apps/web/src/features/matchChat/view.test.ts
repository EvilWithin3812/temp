import { describe, expect, it } from 'vitest';
import type { MatchChatMessage } from '@circle/shared';
import { chatPreview, chatReadOnlyNotice, chatSubtitle, emptyChatText, eventText } from './view';

const line = (over: Partial<MatchChatMessage>): MatchChatMessage => ({
  id: 'm', matchId: 'g', kind: 'text', from: 'Riya', mine: false, text: null, sentAt: '2026-11-29T10:00:00.000Z', ...over,
});

describe('game group chat view', () => {
  it('words events by first name, with "organizer" for the new leader', () => {
    expect(eventText(line({ kind: 'joined' }))).toBe('Riya joined');
    expect(eventText(line({ kind: 'left', from: 'Kabir' }))).toBe('Kabir left');
    expect(eventText(line({ kind: 'removed', from: 'Meera' }))).toBe('Meera was removed');
    expect(eventText(line({ kind: 'host' }))).toBe('Riya is now the organizer');
    expect(eventText(line({ kind: 'host', mine: true }))).toBe('You are now the organizer');
  });

  it('previews the last line, subtitles with everyone, and goes read-only when over', () => {
    expect(chatPreview({ lastMessage: line({ text: 'bring a bat' }) })).toBe('Riya: bring a bat');
    expect(chatPreview({ lastMessage: line({ kind: 'removed', from: 'Dev' }) })).toBe('Dev was removed');
    expect(chatPreview({ lastMessage: null })).toBe('No messages yet');
    const now = new Date(2026, 10, 29, 10, 0);
    const chat = {
      match: { sport: 'Cricket' as const, startsAt: new Date(2026, 10, 29, 16, 0).toISOString(), playersTotal: 8, playersIn: 5, status: 'recruiting' as const },
      members: [{ name: 'Kabir', isOrganizer: true, isMe: true }, { name: 'Dev', isOrganizer: false, isMe: false }],
    };
    expect(chatSubtitle(chat, now)).toBe('Today 4:00 PM · Kabir, Dev');
    expect(emptyChatText({ members: chat.members.slice(0, 1) })).toBe('No one has joined yet. Players you accept join this chat.');
    expect(emptyChatText(chat)).toBe('Say hi to everyone in this game.');
    expect(chatReadOnlyNotice({ canSend: true })).toBeNull();
    expect(chatReadOnlyNotice({ canSend: false })).toBe('This game is over. The chat is read-only now.');
  });
});
