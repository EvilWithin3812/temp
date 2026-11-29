import type { Conversation, DmMessage, DmParticipant, DmSubject } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { ChatRepository } from './repository';
import type { ConversationOverview, ConversationRecord, ListingSubjects, MatchSubjects, MessageRecord } from './types';

/**
 * DMs (docs/TECH.md → State machines → DM conversation). Owned by the chat module.
 * - One-to-one, about one subject: a listing (one per listing and buyer) or a match (one per
 *   match and player). Opened get-or-create through `DmDirectory` (see `./directory`) by the
 *   subject's own module, which decides whether a new one may be opened.
 * - Per participant `unread ⇄ read`, kept as a read cursor (`dm_reads.last_read_at`).
 * - People are author ids; names and enrollment numbers come from accounts' public profiles.
 * - Privacy: listing DMs show the other side's first name + enrollment number; match DMs the
 *   first name only (no `enrollment` key at all).
 * Reads subjects through chat's own ports (`ListingSubjects`, `MatchSubjects`) and accounts'
 * public interface only; imports neither market nor sports.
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

const isParticipant = (c: ConversationRecord, authorId: string) =>
  c.starterAuthorId === authorId || c.ownerAuthorId === authorId;

export function createChatService({ repo, listings, matches, accounts, now }: ChatServiceDeps): ChatService {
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

  async function subjectOf(c: ConversationRecord): Promise<DmSubject> {
    if (c.subject.kind === 'listing') {
      const l = await listings.getSummary(c.subject.id);
      if (!l) throw new Error('Conversation refers to a missing listing');
      return { kind: 'listing', id: l.id, title: l.title, pricePaise: l.pricePaise, status: l.status };
    }
    const [m, request] = await Promise.all([
      matches.getSummary(c.subject.id),
      matches.getRequestOf(c.subject.id, c.starterAuthorId),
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
    const isStarter = c.starterAuthorId === viewer.authorId;
    const otherId = isStarter ? c.ownerAuthorId : c.starterAuthorId;
    const [subject, profile] = await Promise.all([subjectOf(c), accounts.getPublicProfile(otherId)]);
    const listing = c.subject.kind === 'listing';
    // Buy & Sell is never anonymous (first name + enrollment; only students can take part, so
    // the other side always has one). Sports shows the first name only, so staff can join too.
    if (!profile) throw new Error('Conversation refers to a missing participant');
    let other: DmParticipant = { name: profile.name };
    if (listing) {
      if (!profile.enrollment) throw new Error('Buy & Sell conversation with someone without an enrollment number');
      other = { name: profile.name, enrollment: profile.enrollment };
    }
    return {
      id: c.id,
      subject,
      role: listing ? (isStarter ? 'buyer' : 'seller') : isStarter ? 'player' : 'organizer',
      other,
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
