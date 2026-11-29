import type { ChatMessage } from '@circle/shared';

export type ChatRow =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'message'; key: string; message: ChatMessage; showName: boolean; tight: boolean };

/** Day separators, and consecutive messages from the same sender grouped (name shown once). */
export function groupMessages(messages: ChatMessage[], dayOf: (iso: string) => string): ChatRow[] {
  const rows: ChatRow[] = [];
  let lastDay: string | null = null;
  let lastFrom: string | null = null;
  for (const m of messages) {
    const day = dayOf(m.sentAt);
    if (day !== lastDay) {
      rows.push({ kind: 'day', key: `day-${m.id}`, label: day });
      lastDay = day;
      lastFrom = null;
    }
    const sender = m.mine ? '__me__' : m.from;
    const first = sender !== lastFrom;
    rows.push({ kind: 'message', key: m.id, message: m, showName: first && !m.mine, tight: !first });
    lastFrom = sender;
  }
  return rows;
}
