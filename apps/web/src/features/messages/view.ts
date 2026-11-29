import type { Conversation } from '@circle/shared';

/** "You: …" for my last message, the text for theirs, a hint when nobody has written yet. */
export function previewOf(c: Pick<Conversation, 'lastMessage'>): string {
  if (!c.lastMessage) return 'No messages yet';
  return c.lastMessage.mine ? `You: ${c.lastMessage.text}` : c.lastMessage.text;
}

/** My side of the deal, shown on the DM's listing strip. */
export const roleLabel = (role: Conversation['role']) => (role === 'seller' ? 'Selling' : 'Buying');
