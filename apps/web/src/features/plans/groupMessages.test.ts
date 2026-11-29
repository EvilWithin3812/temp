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
    expect(rows.map((r) => (r.kind === 'day' ? `day:${r.label}` : `${r.message.id}:${r.showName ? 'name' : '-'}`))).toEqual([
      'day:2026-11-28', 'a:name', 'b:-', 'day:2026-11-29', 'c:name', 'd:-',
    ]);
  });
});
