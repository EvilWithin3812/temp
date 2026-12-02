import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@circle/shared';
import { groupMessages } from './groupMessages';

const msg = (id: string, from: string, sentAt: string, mine = false): ChatMessage => ({ id, planId: 'p', from, mine, text: id, sentAt });

describe('groupMessages', () => {
  it('shows the sender name once per run and adds day separators', () => {
    const rows = groupMessages(
      [msg('a', 'Aarav', '2026-11-28T10:00:00Z'), msg('b', 'Aarav', '2026-11-28T10:01:00Z'), msg('c', 'Meera', '2026-11-29T09:00:00Z'), msg('d', 'You', '2026-11-29T09:05:00Z', true)],
      (iso) => iso.slice(0, 10),
    );
    expect(rows.map((r) => (r.kind === 'day' ? `day:${r.label}` : r.kind === 'event' ? 'event' : `${r.message.id}:${r.showName ? 'name' : '-'}`))).toEqual([
      'day:2026-11-28', 'a:name', 'b:-', 'day:2026-11-29', 'c:name', 'd:-',
    ]);
  });
});

describe('groupMessages: ride group chat events', () => {
  type Line = { id: string; sentAt: string; mine: boolean; from: string; kind: string };
  const line = (id: string, from: string, kind = 'text', mine = false): Line => ({ id, from, kind, mine, sentAt: '2026-11-28T10:00:00Z' });

  it('puts events on their own line and starts a new run after one', () => {
    const rows = groupMessages([line('a', 'Asha'), line('b', 'Rahul', 'joined'), line('c', 'Asha'), line('d', 'Asha')], (iso) => iso.slice(0, 10));
    expect(rows.map((r) => (r.kind === 'day' ? 'day' : r.kind === 'event' ? `event:${r.message.id}` : `${r.message.id}:${r.showName ? 'name' : '-'}`))).toEqual([
      'day', 'a:name', 'event:b', 'c:name', 'd:-',
    ]);
  });
});
