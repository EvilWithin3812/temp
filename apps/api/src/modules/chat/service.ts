import type { Conversation, DmMessage } from '@circle/shared';
import type { Clock } from '../../clock';
import type { Viewer } from '../../auth/requireUser';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { MarketService } from '../market';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, MessageRecord } from './types';

/**
 * Buy & Sell DMs (docs/TECH.md → State machines → DM conversation). Owned by the chat module.
 * - One conversation per (listing, buyer), created by "Message seller" (get-or-create).
 * - Never with yourself; new ones only while the listing is `active`; existing ones stay open.
 * - Per participant `unread ⇄ read`, kept as a read cursor (`dm_reads.last_read_at`).
 * Uses the market and accounts modules through their public interfaces only.
 */
export interface ChatService {
  /** Get-or-create the viewer's DM about a listing. 404 unknown, 403 own listing, 409 not active (unless it exists). */
  openForListing(viewer: Viewer, listingId: string): Promise<{ conversationId: string }>;
  /** The viewer's conversations, latest activity first. */
  list(viewer: Viewer): Promise<Conversation[]>;
  /** 404 for non-participants (existence is not revealed). */
  get(viewer: Viewer, conversationId: string): Promise<Conversation>;
  /** Oldest first; moves the viewer's read cursor to the newest message. */
  messages(viewer: Viewer, conversationId: string): Promise<DmMessage[]>;
  send(viewer: Viewer, conversationId: string, text: string): Promise<DmMessage>;
}

export interface ChatServiceDeps {
  repo: ChatRepository;
  market: Pick<MarketService, 'getSummary'>;
  accounts: Pick<AccountsService, 'getPublicProfile'>;
  now: Clock;
}

const isParticipant = (c: ConversationRecord, accountId: string) =>
  c.buyerAccountId === accountId || c.sellerAccountId === accountId;

export function createChatService({ repo, market, accounts, now }: ChatServiceDeps): ChatService {
  async function participantConversation(viewer: Viewer, conversationId: string): Promise<ConversationRecord> {
    const c = await repo.findById(conversationId);
    if (!c || !isParticipant(c, viewer.accountId)) throw new AppError('not_found', 'Conversation not found');
    return c;
  }

  function toMessage(viewer: Viewer, m: MessageRecord): DmMessage {
    return {
      id: m.id,
      conversationId: m.conversationId,
      mine: m.senderAccountId === viewer.accountId,
      text: m.text,
      sentAt: m.sentAt.toISOString(),
    };
  }

  async function toConversation(viewer: Viewer, o: ConversationOverview): Promise<Conversation> {
    const c = o.conversation;
    const role = c.buyerAccountId === viewer.accountId ? 'buyer' : 'seller';
    const otherId = role === 'buyer' ? c.sellerAccountId : c.buyerAccountId;
    const [listing, other] = await Promise.all([market.getSummary(c.listingId), accounts.getPublicProfile(otherId)]);
    if (!listing || !other) throw new Error('Conversation refers to a missing listing or account');
    return {
      id: c.id,
      listing: { id: listing.id, title: listing.title, pricePaise: listing.pricePaise, status: listing.status },
      role,
      other: { name: other.name, enrollment: other.enrollment },
      lastMessage: o.lastMessage
        ? {
            text: o.lastMessage.text,
            sentAt: o.lastMessage.sentAt.toISOString(),
            mine: o.lastMessage.senderAccountId === viewer.accountId,
          }
        : null,
      unread: o.unread,
      updatedAt: (c.lastMessageAt ?? c.createdAt).toISOString(),
    };
  }

  return {
    async openForListing(viewer, listingId) {
      const listing = await market.getSummary(listingId);
      if (!listing) throw new AppError('not_found', 'Listing not found');
      if (listing.sellerAccountId === viewer.accountId) {
        throw new AppError('forbidden', "You can't message yourself about your own listing");
      }
      const existing = await repo.findByListingAndBuyer(listingId, viewer.accountId);
      if (existing) return { conversationId: existing.id };
      if (listing.status !== 'active') throw new AppError('conflict', 'This listing is no longer available');
      const created = await repo.getOrCreate({
        listingId,
        buyerAccountId: viewer.accountId,
        sellerAccountId: listing.sellerAccountId,
        createdAt: now(),
      });
      return { conversationId: created.id };
    },

    async list(viewer) {
      const overviews = await repo.listOverviews(viewer.accountId);
      return Promise.all(overviews.map((o) => toConversation(viewer, o)));
    },

    async get(viewer, conversationId) {
      await participantConversation(viewer, conversationId);
      const o = await repo.getOverview(conversationId, viewer.accountId);
      if (!o) throw new AppError('not_found', 'Conversation not found');
      return toConversation(viewer, o);
    },

    async messages(viewer, conversationId) {
      await participantConversation(viewer, conversationId);
      const rows = await repo.listMessages(conversationId);
      const newest = rows[rows.length - 1];
      if (newest) await repo.advanceReadCursor(conversationId, viewer.accountId, newest.sentAt);
      return rows.map((m) => toMessage(viewer, m));
    },

    async send(viewer, conversationId, text) {
      await participantConversation(viewer, conversationId);
      const body = text.trim();
      if (body.length === 0) throw new AppError('invalid', 'Message is empty');
      const m = await repo.insertMessage({ conversationId, senderAccountId: viewer.accountId, text: body, sentAt: now() });
      return toMessage(viewer, m);
    },
  };
}
