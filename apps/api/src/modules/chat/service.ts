import type { Conversation, DmMessage } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { MarketService } from '../market';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, MessageRecord } from './types';

/**
 * Buy & Sell DMs (docs/TECH.md → State machines → DM conversation). Owned by the chat module.
 * - One conversation per (listing, buyer), created by "Message seller" (get-or-create).
 * - Never with yourself; new ones only while the listing is `active`; existing ones stay open.
 * - Per participant `unread ⇄ read`, kept as a read cursor (`dm_reads.last_read_at`).
 * - People are author ids; names and enrollment numbers come from accounts' public profiles.
 * Uses the market and accounts modules through their public interfaces only.
 */
export interface ChatService {
  /**
   * Get-or-create the viewer's DM about a listing. 404 unknown, 403 own listing or staff
   * (both sides see each other's enrollment number), 409 not active (unless it exists).
   */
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

const isParticipant = (c: ConversationRecord, authorId: string) =>
  c.buyerAuthorId === authorId || c.sellerAuthorId === authorId;

export function createChatService({ repo, market, accounts, now }: ChatServiceDeps): ChatService {
  async function participantConversation(viewer: Viewer, conversationId: string): Promise<ConversationRecord> {
    const c = await repo.findById(conversationId);
    if (!c || !isParticipant(c, viewer.authorId)) throw new AppError('not_found', 'Conversation not found');
    return c;
  }

  function toMessage(viewer: Viewer, m: MessageRecord): DmMessage {
    return {
      id: m.id,
      conversationId: m.conversationId,
      mine: m.senderAuthorId === viewer.authorId,
      text: m.text,
      sentAt: m.sentAt.toISOString(),
    };
  }

  async function toConversation(viewer: Viewer, o: ConversationOverview): Promise<Conversation> {
    const c = o.conversation;
    const role = c.buyerAuthorId === viewer.authorId ? 'buyer' : 'seller';
    const otherId = role === 'buyer' ? c.sellerAuthorId : c.buyerAuthorId;
    const [listing, other] = await Promise.all([market.getSummary(c.listingId), accounts.getPublicProfile(otherId)]);
    if (!listing || !other?.enrollment) throw new Error('Conversation refers to a missing listing or participant');
    return {
      id: c.id,
      listing: { id: listing.id, title: listing.title, pricePaise: listing.pricePaise, status: listing.status },
      role,
      other: { name: other.name, enrollment: other.enrollment },
      lastMessage: o.lastMessage
        ? {
            text: o.lastMessage.text,
            sentAt: o.lastMessage.sentAt.toISOString(),
            mine: o.lastMessage.senderAuthorId === viewer.authorId,
          }
        : null,
      unread: o.unread,
      updatedAt: (c.lastMessageAt ?? c.createdAt).toISOString(),
    };
  }

  return {
    async openForListing(viewer, listingId) {
      if (viewer.enrollment === null) {
        throw new AppError(
          'forbidden',
          "Staff and faculty can't message on Buy & Sell: both sides see each other's enrollment number.",
        );
      }
      const listing = await market.getSummary(listingId);
      if (!listing) throw new AppError('not_found', 'Listing not found');
      if (listing.sellerAuthorId === viewer.authorId) {
        throw new AppError('forbidden', "You can't message yourself about your own listing");
      }
      const existing = await repo.findByListingAndBuyer(listingId, viewer.authorId);
      if (existing) return { conversationId: existing.id };
      if (listing.status !== 'active') throw new AppError('conflict', 'This listing is no longer available');
      const created = await repo.getOrCreate({
        listingId,
        buyerAuthorId: viewer.authorId,
        sellerAuthorId: listing.sellerAuthorId,
        createdAt: now(),
      });
      return { conversationId: created.id };
    },

    async list(viewer) {
      const overviews = await repo.listOverviews(viewer.authorId);
      return Promise.all(overviews.map((o) => toConversation(viewer, o)));
    },

    async get(viewer, conversationId) {
      await participantConversation(viewer, conversationId);
      const o = await repo.getOverview(conversationId, viewer.authorId);
      if (!o) throw new AppError('not_found', 'Conversation not found');
      return toConversation(viewer, o);
    },

    async messages(viewer, conversationId) {
      await participantConversation(viewer, conversationId);
      const rows = await repo.listMessages(conversationId);
      const newest = rows[rows.length - 1];
      if (newest) await repo.advanceReadCursor(conversationId, viewer.authorId, newest.sentAt);
      return rows.map((m) => toMessage(viewer, m));
    },

    async send(viewer, conversationId, text) {
      await participantConversation(viewer, conversationId);
      const body = text.trim();
      if (body.length === 0) throw new AppError('invalid', 'Message is empty');
      const m = await repo.insertMessage({ conversationId, senderAuthorId: viewer.authorId, text: body, sentAt: now() });
      return toMessage(viewer, m);
    },
  };
}
