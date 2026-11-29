import type { ChatMessage } from '@circle/shared';

/** What grouping needs: plan chat messages carry a sender name; one-to-one DMs don't. */
export interface GroupableMessage {
  id: string;
  sentAt: string;
  mine: boolean;
  from?: string;
}

export type ChatRow<M extends GroupableMessage = ChatMessage> =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'message'; key: string; message: M; showName: boolean; tight: boolean };

/** Day separators, and consecutive messages from the same sender grouped (name shown once). */
export function groupMessages<M extends GroupableMessage>(messages: M[], dayOf: (iso: string) => string): ChatRow<M>[] {
  const rows: ChatRow<M>[] = [];
  let lastDay: string | null = null;
  let lastFrom: string | null = null;
  for (const m of messages) {
    const day = dayOf(m.sentAt);
    if (day !== lastDay) {
      rows.push({ kind: 'day', key: `day-${m.id}`, label: day });
      lastDay = day;
      lastFrom = null;
    }
    const sender = m.mine ? '__me__' : (m.from ?? '__other__');
    const first = sender !== lastFrom;
    rows.push({ kind: 'message', key: m.id, message: m, showName: first && !m.mine && m.from !== undefined, tight: !first });
    lastFrom = sender;
  }
  return rows;
}
