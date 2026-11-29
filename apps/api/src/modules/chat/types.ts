/** One Buy & Sell DM: one per (listing, buyer). Author ids never leave the server. */
export interface ConversationRecord {
  id: string;
  listingId: string;
  buyerAuthorId: string;
  sellerAuthorId: string;
  createdAt: Date;
  lastMessageAt: Date | null;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  senderAuthorId: string;
  text: string;
  sentAt: Date;
}

/** A conversation seen by one participant: latest message and their unread count. */
export interface ConversationOverview {
  conversation: ConversationRecord;
  lastMessage: MessageRecord | null;
  /** Messages from the other side sent after this participant's read cursor. */
  unread: number;
}

export interface NewConversation {
  listingId: string;
  buyerAuthorId: string;
  sellerAuthorId: string;
  createdAt: Date;
}

export interface NewMessage {
  conversationId: string;
  senderAuthorId: string;
  text: string;
  sentAt: Date;
}
