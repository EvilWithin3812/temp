import type { ChatMessage } from '@circle/shared';

/**
 * What grouping needs: group chat messages carry a sender name; one-to-one DMs don't. A ride group
 * chat also has event lines (`kind` other than `text`: someone joined, left…), which stand alone.
 */
export interface GroupableMessage {
  id: string;
  sentAt: string;
  mine: boolean;
  from?: string;
  kind?: string;
}

export type ChatRow<M extends GroupableMessage = ChatMessage> =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'event'; key: string; message: M }
  | { kind: 'message'; key: string; message: M; showName: boolean; tight: boolean };

/** Day separators, and consecutive messages from the same sender grouped (name shown once). An event breaks a run. */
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
    if (m.kind !== undefined && m.kind !== 'text') {
      rows.push({ kind: 'event', key: m.id, message: m });
      lastFrom = null;
      continue;
    }
    const sender = m.mine ? '__me__' : (m.from ?? '__other__');
    const first = sender !== lastFrom;
    rows.push({ kind: 'message', key: m.id, message: m, showName: first && !m.mine && m.from !== undefined, tight: !first });
    lastFrom = sender;
  }
  return rows;
}
