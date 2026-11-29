import type { Conversation, DmMessage, DmParticipant, DmSubject } from '@circle/shared';
import type { Clock } from '../../clock';
import type { Viewer } from '../../auth/requireUser';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, ListingSubjects, MatchSubjects, MessageRecord } from './types';

/**
 * DMs (docs/TECH.md → State machines → DM conversation). Owned by the chat module.
 * - One-to-one, about one subject: a listing (per listing and buyer) or a match (per match and
 *   player). Opened get-or-create through `DmDirectory` (see `./directory`) by the subject's module.
 * - Per participant `unread ⇄ read`, kept as a read cursor (`dm_reads.last_read_at`).
 * - Privacy: listing DMs show the other side's display name + enrollment number; match DMs the
 *   display name only (no `enrollment` key at all).
 * Reads subjects through chat's own ports (`ListingSubjects`, `MatchSubjects`) and accounts'
 * public interface only.
 */
export interface ChatService {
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
  listings: ListingSubjects;
  matches: MatchSubjects;
  accounts: Pick<AccountsService, 'getPublicProfile'>;
  now: Clock;
}

const isParticipant = (c: ConversationRecord, accountId: string) =>
  c.starterAccountId === accountId || c.ownerAccountId === accountId;

export function createChatService({ repo, listings, matches, accounts, now }: ChatServiceDeps): ChatService {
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

  async function subjectOf(c: ConversationRecord): Promise<DmSubject> {
    if (c.subject.kind === 'listing') {
      const l = await listings.getSummary(c.subject.id);
      if (!l) throw new Error('Conversation refers to a missing listing');
      return { kind: 'listing', id: l.id, title: l.title, pricePaise: l.pricePaise, status: l.status };
    }
    const [m, request] = await Promise.all([
      matches.getSummary(c.subject.id),
      matches.getRequestOf(c.subject.id, c.starterAccountId),
    ]);
    if (!m) throw new Error('Conversation refers to a missing match');
    return {
      kind: 'match',
      id: m.id,
      sport: m.sport,
      startsAt: m.startsAt.toISOString(),
      playersTotal: m.playersTotal,
      playersIn: m.playersIn,
      status: m.status,
      request,
    };
  }

  async function toConversation(viewer: Viewer, o: ConversationOverview): Promise<Conversation> {
    const c = o.conversation;
    const isStarter = c.starterAccountId === viewer.accountId;
    const otherId = isStarter ? c.ownerAccountId : c.starterAccountId;
    const [subject, profile] = await Promise.all([subjectOf(c), accounts.getPublicProfile(otherId)]);
    if (!profile) throw new Error('Conversation refers to a missing account');
    const listing = c.subject.kind === 'listing';
    // Buy & Sell is never anonymous (name + enrollment); Sports shows the display name only.
    const other: DmParticipant = listing ? { name: profile.name, enrollment: profile.enrollment } : { name: profile.name };
    return {
      id: c.id,
      subject,
      role: listing ? (isStarter ? 'buyer' : 'seller') : isStarter ? 'player' : 'organizer',
      other,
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
