import type { Conversation, DmMessage, DmParticipant, DmSubject, JoinRequest } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { ChatRepository } from './repository';
import type {
  ConversationOverview,
  ConversationRecord,
  ListingSubjects,
  LostItemSubjects,
  MatchSubjects,
  MessageRecord,
  RideSubjects,
  SubjectKind,
} from './types';
import type { StatsCounter } from '../stats';
import type { ConversationSubject, NotificationSender } from '../notifications';

/**
 * DMs (docs/TECH.md → State machines → DM conversation). Owned by the chat module.
 * - One-to-one, about one subject: a listing (one per listing and buyer), a match (one per
 *   match and player), a Lost & Found item (one per item and replier) or a ride (one per ride,
 *   rider and host: after the host leaves, asking the new host opens a new DM). Opened
 *   get-or-create through `DmDirectory` (see `./directory`) by the subject's own module, which
 *   decides whether a new one may be opened. A ride's group chat is not a DM: the rides module
 *   owns it (`rides/groupChat.ts`).
 * - `canReply`: listing, match and Lost & Found DMs always; a ride DM only while its owner is still
 *   the ride's host and the ride is `open` or the rider was accepted (rule owned by rides, read
 *   through `RideSubjects`). Applies to both sides, and `send` refuses with 409 when it's false.
 * - Per participant `unread ⇄ read`, kept as a read cursor (`dm_reads.last_read_at`).
 * - People are author ids; names and enrollment numbers come from accounts' public profiles.
 * - Each message rings the other participant's bell ("New message", naming the subject, never the
 *   sender) through the `NotificationSender` port, after it is stored; it never throws. The first
 *   message `DmDirectory` posts when a DM opens doesn't: the opening module sends its own.
 * - Privacy: listing DMs show the other side's first name + enrollment number; match and ride
 *   DMs the first name only (no `enrollment` key at all), and so do Lost & Found: the poster sees the
 *   replier's first name; the replier sees "Anonymous" for an anonymous post (the poster's
 *   profile isn't even looked up), else the poster's first name only.
 * Reads subjects through chat's own ports (`ListingSubjects`, `MatchSubjects`, `RideSubjects`)
 * and accounts' public interface only; imports none of market, sports or rides.
 */
export interface ChatService {
  /** The viewer's conversations, latest activity first. */
  list(viewer: Viewer): Promise<Conversation[]>;
  /** 404 for non-participants (existence is not revealed). */
  get(viewer: Viewer, conversationId: string): Promise<Conversation>;
  /** Oldest first; moves the viewer's read cursor to the newest message. */
  messages(viewer: Viewer, conversationId: string): Promise<DmMessage[]>;
  /** 409 when the conversation can't be written in any more (`canReply` false). */
  send(viewer: Viewer, conversationId: string, text: string): Promise<DmMessage>;
  /**
   * Delete a chat for me (decision 44): it leaves my list (its messages so far count as read while
   * it stays deleted, and its bell item is marked read); the other person
   * keeps everything, and it comes back when they write again. 404 for non-participants; 409 for a
   * seat or join request still waiting for my answer (answer it first).
   */
  hide(viewer: Viewer, conversationId: string): Promise<void>;
  /** Undo `hide`. 404 for non-participants. */
  restore(viewer: Viewer, conversationId: string): Promise<void>;

  // Chat clean-up (decision 45): the job asks, then erases (after the bell items about them go).
  /** DMs whose subject is over long enough at `at` (each subject's own module decides). */
  conversationsDue(at: Date): Promise<string[]>;
  /** Erases those DMs for both people. */
  eraseConversations(conversationIds: readonly string[]): Promise<void>;
}

export interface ChatServiceDeps {
  repo: ChatRepository;
  listings: ListingSubjects;
  matches: MatchSubjects;
  rides: RideSubjects;
  lostItems: LostItemSubjects;
  accounts: Pick<AccountsService, 'getPublicProfile'>;
  /** Admin page counters: DM messages, DMs opened. */
  stats: StatsCounter;
  /** The bell: "New message" to the other participant. */
  notifications: NotificationSender;
  now: Clock;
}

const isParticipant = (c: ConversationRecord, authorId: string) =>
  c.starterAuthorId === authorId || c.ownerAuthorId === authorId;

const ROLES: Record<ConversationRecord['subject']['kind'], { starter: Conversation['role']; owner: Conversation['role'] }> = {
  listing: { starter: 'buyer', owner: 'seller' },
  match: { starter: 'player', owner: 'organizer' },
  ride: { starter: 'rider', owner: 'organizer' },
  lost: { starter: 'replier', owner: 'poster' },
};

const ANONYMOUS: DmParticipant = { name: 'Anonymous', anonymous: true };

/** What the bell says a DM is about: the subject's name and time, never a person. */
function bellSubjectOf(s: DmSubject): ConversationSubject {
  switch (s.kind) {
    case 'listing':
      return { kind: 'listing', title: s.title };
    case 'ride':
      return { kind: 'ride', destination: s.destination, departAt: new Date(s.departAt) };
    case 'match':
      return { kind: 'match', sport: s.sport, startsAt: new Date(s.startsAt) };
    case 'lost':
      return { kind: 'lost', itemKind: s.itemKind, what: s.what };
  }
}

export function createChatService({
  repo,
  listings,
  matches,
  rides,
  lostItems,
  accounts,
  stats,
  notifications,
  now,
}: ChatServiceDeps): ChatService {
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

  async function lostItemOf(c: ConversationRecord) {
    const item = await lostItems.getSummary(c.subject.id);
    if (!item) throw new Error('Conversation refers to a missing lost & found item');
    return item;
  }

  /**
   * The starter's request as this DM should show it. A ride or match has one request per person,
   * which follows the current host: in a DM with a former host (organizer) it would show a later
   * request, filed with the new host, as if it were made here (with Accept / Decline that can only
   * fail). So there, only what happened in this DM is shown: declined because the host left, or
   * this person became the host. Otherwise none.
   */
  function requestInThisDm(c: ConversationRecord, request: JoinRequest | null, currentOwner: string): JoinRequest | null {
    if (!request || c.ownerAuthorId === currentOwner) return request;
    if (request.status === 'promoted' || (request.status === 'declined' && request.declinedBecauseHostLeft)) return request;
    return null;
  }

  async function subjectOf(c: ConversationRecord): Promise<DmSubject> {
    if (c.subject.kind === 'lost') {
      const item = await lostItemOf(c);
      return { kind: 'lost', id: item.id, itemKind: item.kind, what: item.what, photoUrl: item.photoUrl, status: item.status };
    }
    if (c.subject.kind === 'listing') {
      const l = await listings.getSummary(c.subject.id);
      if (!l) throw new Error('Conversation refers to a missing listing');
      return { kind: 'listing', id: l.id, title: l.title, pricePaise: l.pricePaise, status: l.status };
    }
    if (c.subject.kind === 'ride') {
      const [r, request] = await Promise.all([
        rides.getSummary(c.subject.id),
        rides.getRequestOf(c.subject.id, c.starterAuthorId),
      ]);
      if (!r) throw new Error('Conversation refers to a missing ride');
      return {
        kind: 'ride',
        id: r.id,
        direction: r.direction,
        destination: r.destination,
        departAt: r.departAt.toISOString(),
        seatsTotal: r.seatsTotal,
        seatsTaken: r.seatsTaken,
        status: r.status,
        request: requestInThisDm(c, request, r.ownerAuthorId),
      };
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
      request: requestInThisDm(c, request, m.organizerAuthorId),
    };
  }

  /**
   * Listing and Lost & Found DMs: always. Ride and match DMs: as the rides / sports module says
   * (both sides alike).
   */
  function canReplyIn(c: ConversationRecord): Promise<boolean> {
    if (c.subject.kind === 'ride') return rides.canReply(c.subject.id, c.starterAuthorId, c.ownerAuthorId);
    if (c.subject.kind === 'match') return matches.canReply(c.subject.id, c.starterAuthorId, c.ownerAuthorId);
    return Promise.resolve(true);
  }

  /** Why a ride or match DM is read-only: the host (organizer) changed, or the ride stopped taking riders. */
  async function cantReplyMessage(c: ConversationRecord): Promise<string> {
    if (c.subject.kind === 'match') return 'This game has a new organizer. This chat is read-only now.';
    const ride = await rides.getSummary(c.subject.id);
    return ride && ride.ownerAuthorId !== c.ownerAuthorId
      ? 'This ride has a new host. This chat is read-only now.'
      : 'This ride is full. Only riders in it can still message.';
  }

  async function toConversation(viewer: Viewer, o: ConversationOverview): Promise<Conversation> {
    const c = o.conversation;
    const isStarter = c.starterAuthorId === viewer.authorId;
    const [subject, other, canReply] = await Promise.all([subjectOf(c), otherOf(c, isStarter), canReplyIn(c)]);
    return {
      id: c.id,
      subject,
      role: isStarter ? ROLES[c.subject.kind].starter : ROLES[c.subject.kind].owner,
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
      canReply,
    };
  }

  /** The other side as the viewer may see them (see the privacy rules above). */
  async function otherOf(c: ConversationRecord, viewerIsStarter: boolean): Promise<DmParticipant> {
    const otherId = viewerIsStarter ? c.ownerAuthorId : c.starterAuthorId;
    if (c.subject.kind === 'lost' && viewerIsStarter) {
      // The viewer replied to a post: an anonymous poster stays anonymous.
      if ((await lostItemOf(c)).anonymous) return ANONYMOUS;
      const poster = await accounts.getPublicProfile(otherId);
      if (!poster) throw new Error('Conversation refers to a missing participant');
      // A named poster by first name only (staff and faculty always post anonymously).
      return poster.enrollment ? { name: poster.name } : ANONYMOUS;
    }
    const profile = await accounts.getPublicProfile(otherId);
    const listing = c.subject.kind === 'listing';
    // Buy & Sell is never anonymous (first name + enrollment; only students can take part, so
    // the other side always has one). Sports and Rides show the first name only, so staff can join too.
    if (!profile) throw new Error('Conversation refers to a missing participant');
    let other: DmParticipant = { name: profile.name };
    if (listing) {
      if (!profile.enrollment) throw new Error('Buy & Sell conversation with someone without an enrollment number');
      other = { name: profile.name, enrollment: profile.enrollment };
    }
    return other;
  }

  return {
    async list(viewer) {
      const overviews = await repo.listOverviews(viewer.authorId);
      const conversations = await Promise.all(overviews.map((o) => toConversation(viewer, o)));
      await stats.count('open.dms');
      return conversations;
    },

    async hide(viewer, conversationId) {
      const c = await participantConversation(viewer, conversationId);
      if (c.ownerAuthorId === viewer.authorId && (c.subject.kind === 'ride' || c.subject.kind === 'match')) {
        const subject = await subjectOf(c);
        if ((subject.kind === 'ride' || subject.kind === 'match') && subject.request?.status === 'requested') {
          throw new AppError('conflict', 'Accept or decline the request first.');
        }
      }
      // The read cursor stays: messages up to the hide count as read only while it's hidden, so
      // Undo brings the chat back exactly as it was. Its bell item counts as dealt with.
      await repo.hide(c.id, viewer.authorId, now());
      await notifications.conversationSeen(viewer.authorId, c.id);
    },

    async conversationsDue(at) {
      const ports: Record<SubjectKind, { chatsDueAmong(ids: readonly string[], at: Date): Promise<string[]> }> = {
        listing: listings,
        match: matches,
        ride: rides,
        lost: lostItems,
      };
      const due: string[] = [];
      for (const [kind, port] of Object.entries(ports) as Array<[SubjectKind, (typeof ports)[SubjectKind]]>) {
        const subjects = await port.chatsDueAmong(await repo.subjectIdsWithDms(kind), at);
        due.push(...(await repo.conversationIdsAbout(kind, subjects)));
      }
      return due;
    },

    async eraseConversations(conversationIds) {
      await repo.erase(conversationIds);
    },

    async restore(viewer, conversationId) {
      const c = await participantConversation(viewer, conversationId);
      await repo.unhide(c.id, viewer.authorId);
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
      const c = await participantConversation(viewer, conversationId);
      const body = text.trim();
      if (body.length === 0) throw new AppError('invalid', 'Message is empty');
      if (!(await canReplyIn(c))) throw new AppError('conflict', await cantReplyMessage(c));
      const m = await repo.insertMessage({ conversationId, senderAuthorId: viewer.authorId, text: body, sentAt: now() });
      await stats.count('dm.message');
      await notifications.conversationEvent({
        kind: 'dm_message',
        recipientAuthorId: c.starterAuthorId === viewer.authorId ? c.ownerAuthorId : c.starterAuthorId,
        actorAuthorId: viewer.authorId,
        about: async () => ({ conversationId, subject: bellSubjectOf(await subjectOf(c)) }),
      });
      return toMessage(viewer, m);
    },
  };
}
