import {
  compareMatches, FEED_LIMITS, FEED_PAGE_SIZE, hotScore, isListingVisible, isLostItemVisible, lostItemStatusAt, MATCH_LIST_GRACE_MS, MY_LISTS_MAX, DEFAULT_NOTIFICATION_SETTINGS, NOTIFICATION_GROUPS, NOTIFICATION_TTL_DAYS, NOTIFICATIONS_MAX, PHOTO_MAX_BYTES, PHOTOS_PER_DAY, sendDmInput, sendMatchChatInput, sendRideChatInput, VIDEO_MAX_BYTES, VIDEO_MAX_SEC, VIDEOS_PER_DAY, UNIVERSITY_DOMAIN, type Conversation, type DmMessage,
  type FeedSort, type JoinRequest, type Listing, type LostItem, type Match, type MatchChat, type MatchChatMessage, type MatchMember, type MediaPurpose, type Me, type Notification, type NotificationGroup, type NotificationKind, type NotificationSettings, type PollView, type Post, type PublicAuthor, type Reply,
  type ReplySort, type Ride, type RideChat, type RideChatMessage, type RideMember,
} from '@circle/shared';
import { createMockAdmin } from './admin';
import { ApiError, type CircleApi, type PendingDetails, type SignInResult } from '../types';
import {
  IDENTITIES, ME_AUTHOR_ID, seedConversations, seedDms, seedJoinRequests, seedListings, seedLostItems, seedMatchChat, seedMatchChatReads, seedMatches,
  seedNotificationSamples, seedPosts, seedReplies, seedRideChat, seedRideChatReads, seedRides, seedSeatRequests,
  type ConversationRow, type DmRow, type JoinRequestRow, type LostRow, type MatchChatRow, type MatchRow, type NotificationRow, type NotificationSubject, type PostRow, type ReplyRow,
  type RideChatRow, type RideRow, type SeatRequestRow,
} from './seed';

/** Rides more than this long past departure drop out of the list (same as matches); their group chat goes read-only. */
const RIDE_LIST_GRACE_MS = 2 * 60 * 60 * 1000;
/** A ride's group chat stays in Messages this long after departure. */
const RIDE_CHAT_LISTED_MS = 7 * 24 * 60 * 60 * 1000;
/** A game's group chat stays in Messages this long after the start (like a ride's). */
const MATCH_CHAT_LISTED_MS = 7 * 24 * 60 * 60 * 1000;

const SESSION_KEY = 'circle.mock.session';

interface MockOptions {
  /** Artificial latency so loading states are visible in the preview. 0 in tests. */
  latencyMs?: number;
  /** Start signed in (handy for tests and screen work). */
  signedIn?: boolean;
  /** Persist the mock session across reloads (browser only). */
  persist?: boolean;
  /** The mock's clock (sold-listing visibility, message times). Tests move it forward. */
  now?: () => Date;
  /** Tests: adjust the seeded matches (e.g. one spot left) before the mock starts. */
  matches?: (seeded: MatchRow[]) => MatchRow[];
  /** Tests: adjust the seeded join requests (e.g. one of mine that was declined). */
  joinRequests?: (seeded: JoinRequestRow[]) => JoinRequestRow[];
  /** Tests: adjust the seeded game group chat lines. */
  matchChat?: (seeded: MatchChatRow[]) => MatchChatRow[];
  /** Tests: adjust the seeded rides (e.g. one seat left). */
  rides?: (seeded: RideRow[]) => RideRow[];
  /** Tests: adjust the seeded seat requests (e.g. one of mine that was accepted). */
  seatRequests?: (seeded: SeatRequestRow[]) => SeatRequestRow[];
  /** Tests: adjust the seeded ride group chat lines. */
  rideChat?: (seeded: RideChatRow[]) => RideChatRow[];
  /** Tests: adjust the seeded DMs (e.g. another rider's DM about my ride). */
  conversations?: (seeded: ConversationRow[]) => ConversationRow[];
  /** Tests: adjust the seeded feed posts (e.g. add enough to fill two pages without the post limit). */
  posts?: (seeded: PostRow[]) => PostRow[];
  /** Tests: adjust the seeded replies (e.g. someone else answering my post). Their notifications follow. */
  replies?: (seeded: ReplyRow[]) => ReplyRow[];
  /** Tests: adjust the signed-in account (e.g. make it staff). */
  me?: (signedIn: Me) => Me;
  /** Length reported for uploaded videos when the browser can't read it from the file (jsdom). Default 15 s. */
  videoDurationSec?: number;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** An uploaded photo or video (the backend's `media_uploads`): usable once, by its uploader, for its purpose. */
interface MediaRow {
  kind: 'photo' | 'video';
  purpose: MediaPurpose;
  url: string;
  used: boolean;
  /** Videos only. */
  durationSec?: number;
}

/** Bell titles: they name the kind, never who did it. */
const NOTIFICATION_TITLES: Record<NotificationKind, string> = {
  reply_to_post: 'New reply on your post',
  reply_to_reply: 'New reply to your reply',
  poll_ended: 'Your poll ended',
  post_upvoted: 'Your post got an upvote',
  reply_upvoted: 'Your reply got an upvote',
  dm_message: 'New message',
  ride_request: 'Someone asked for a seat',
  ride_accepted: 'You got a seat',
  ride_declined: 'Your seat request was declined',
  ride_removed: 'You were removed from a ride',
  match_request: 'Someone wants to join your game',
  match_accepted: "You're in the game",
  match_declined: 'Your request to join was declined',
  match_removed: 'You were removed from a game',
  lost_claim: 'Someone replied to your Lost & Found post',
  group_message: 'New message in a group chat',
  ride_new_host: "The ride you're in has a new host",
  match_new_host: "The game you're in has a new organizer",
};
/** Which You → Notifications switch covers each kind. */
const GROUP_OF_KIND = Object.fromEntries(
  Object.entries(NOTIFICATION_GROUPS).flatMap(([group, kinds]) => kinds.map((k) => [k, group])),
) as Record<NotificationKind, NotificationGroup>;
const NOTIFICATION_TTL_MS = NOTIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000;
/** How much of the post a bell item quotes. */
const NOTIFICATION_BODY_CHARS = 80;

/**
 * In-browser mock of the Circle API. Lives in the web app only, never in backend code.
 * It follows the same privacy rule as the real backend: content rows hold an `authorId`, and
 * the identity table is consulted only to build a `PublicAuthor` the student chose to show.
 */
export function createMockApi(options: MockOptions = {}): CircleApi {
  const latency = options.latencyMs ?? (import.meta.env.MODE === 'test' ? 0 : 180);
  const persist = options.persist ?? import.meta.env.MODE !== 'test';
  const now = options.now ?? (() => new Date());

  const db = {
    posts: options.posts ? options.posts(seedPosts()) : seedPosts(),
    replies: options.replies ? options.replies(seedReplies()) : seedReplies(),
    rides: options.rides ? options.rides(seedRides()) : seedRides(),
    seatRequests: options.seatRequests ? options.seatRequests(seedSeatRequests()) : seedSeatRequests(),
    /** Ride group chats: messages and events, in order. */
    rideChat: options.rideChat ? options.rideChat(seedRideChat()) : seedRideChat(),
    /** Group chat read cursors: newest line seen, by `${rideId}:${authorId}`. */
    rideChatReads: seedRideChatReads(),
    listings: seedListings(),
    matches: options.matches ? options.matches(seedMatches()) : seedMatches(),
    joinRequests: options.joinRequests ? options.joinRequests(seedJoinRequests()) : seedJoinRequests(),
    /** Game group chats: messages and events, in order. */
    matchChat: options.matchChat ? options.matchChat(seedMatchChat()) : seedMatchChat(),
    /** Game chat read cursors: newest line seen, by `${matchId}:${authorId}`. */
    matchChatReads: seedMatchChatReads(),
    lost: seedLostItems(),
    /** Every person's bell items; only mine are ever listed (the mock has one signed-in person). */
    notifications: [] as NotificationRow[],
    /** My You → Notifications switches. */
    notificationSettings: { ...DEFAULT_NOTIFICATION_SETTINGS } as NotificationSettings,
    conversations: options.conversations ? options.conversations(seedConversations()) : seedConversations(),
    dms: seedDms(),
    /** My saved post ids, most recently saved first. */
    savedPostIds: [] as string[],
    /** When I posted, replied or upvoted (ms), for the per-account limits. Post and reply upvotes share one budget. */
    postTimes: [] as number[],
    replyTimes: [] as number[],
    upvoteTimes: [] as number[],
    /** When I uploaded photos and videos (ms), for the daily limits. */
    photoTimes: [] as number[],
    videoTimes: [] as number[],
    /** Uploaded photos by media id (the mock has one signed-in person, so they're all mine). */
    media: new Map<string, MediaRow>(),
    pending: null as PendingDetails | null,
    me: null as Me | null,
  };

  const readSession = (): boolean => {
    if (!persist) return false;
    try { return localStorage.getItem(SESSION_KEY) === '1'; } catch { return false; }
  };
  const writeSession = (on: boolean) => {
    if (!persist) return;
    try { if (on) localStorage.setItem(SESSION_KEY, '1'); else localStorage.removeItem(SESSION_KEY); } catch { /* storage unavailable */ }
  };

  const self = IDENTITIES.find((i) => i.authorId === ME_AUTHOR_ID)!;
  const buildMe = (fullName: string): Me => ({
    kind: 'student',
    firstName: fullName.split(/\s+/)[0] ?? fullName,
    fullName,
    enrollment: self.enrollment,
    course: self.course,
    year: self.year,
    maskedEmail: `${self.email[0]}••••••${UNIVERSITY_DOMAIN}`,
    visibility: { course: true, year: true, interests: false },
  });
  if (options.signedIn || readSession()) db.me = options.me ? options.me(buildMe(self.fullName)) : buildMe(self.fullName);

  const wait = <T,>(value: T): Promise<T> =>
    new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), latency));
  const fail = (code: ConstructorParameters<typeof ApiError>[0], msg: string): Promise<never> =>
    new Promise((_, reject) => setTimeout(() => reject(new ApiError(code, msg)), latency));
  const requireMe = (): Me => {
    if (!db.me) throw new ApiError('forbidden', 'Sign in first');
    return db.me;
  };
  const id = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
  /** Chats I deleted (for me only): conversation id → when. */
  const hiddenAt = new Map<string, string>();
  const readBeforeHide = new Map<string, number>(); // Undo puts the unread count back as it was

  /**
   * A named author as others see them (same rule as the backend's `namedAuthor`): first name, plus
   * course and year when shown (my own switches on You; the seeded people show both).
   */
  const namedOf = (authorId: string): PublicAuthor => {
    const who = IDENTITIES.find((i) => i.authorId === authorId)!;
    const shows = authorId === ME_AUTHOR_ID ? db.me?.visibility : undefined;
    return {
      kind: 'named',
      name: who.firstName,
      ...(shows?.course === false ? {} : { course: who.course }),
      ...(shows?.year === false ? {} : { year: who.year }),
    };
  };

  // ---- projections (identity → what others may see) ----
  const toPost = (row: PostRow): Post => ({
    id: row.id,
    flair: row.flair,
    text: row.text,
    createdAt: row.createdAt,
    author: row.anonymous ? { kind: 'anonymous' } : namedOf(row.authorId),
    imageLabel: row.imageLabel,
    media: row.media,
    poll: row.poll && toPollView(row.poll),
    replyCount: db.replies.filter((r) => r.postId === row.id && r.status === 'published').length,
    upvotes: row.upvotes,
    upvotedByMe: row.upvotedByMe,
    savedByMe: db.savedPostIds.includes(row.id),
    isMine: row.authorId === ME_AUTHOR_ID,
  });

  // ---- Polls (same rules as the backend's polls module): open → closed at `endsAt`, derived, never stored ----
  const isPollOpen = (poll: NonNullable<PostRow['poll']>) => now().getTime() < new Date(poll.endsAt).getTime();
  /** Per-option counts only after I voted, or for everyone once the poll has closed. */
  const toPollView = (poll: NonNullable<PostRow['poll']>): PollView => {
    const { options, endsAt } = poll;
    const totalVotes = sum(options);
    if (!isPollOpen(poll)) return { status: 'closed', options, myOptionId: poll.myVote ?? null, totalVotes, endsAt };
    if (poll.myVote) return { status: 'voted', options, myOptionId: poll.myVote, totalVotes, endsAt };
    return { status: 'not_voted', options: options.map(({ id: oid, label }) => ({ id: oid, label })), totalVotes, endsAt };
  };

  // ---- Replies (same rules as the backend's threads module) ----
  const postOf = (postId: string) => db.posts.find((p) => p.id === postId)!;
  const authorOfPost = (postId: string) => postOf(postId).authorId;
  /** What everyone in the thread sees: `anonymous` for every anonymous reply (+ isOp for the OP), or the first name. */
  const replyAuthor = (r: ReplyRow): { author: PublicAuthor; isOp: boolean } => {
    // On an anonymous post, a reply with the author's name is never marked OP (it would unmask the post).
    const isOp = r.authorId === authorOfPost(r.postId) && (r.anonymous || !postOf(r.postId).anonymous);
    if (!r.anonymous) return { author: namedOf(r.authorId), isOp };
    return { author: { kind: 'anonymous' }, isOp };
  };
  const toReply = (r: ReplyRow): Reply => {
    const answered = r.replyToId ? db.replies.find((x) => x.id === r.replyToId) : undefined;
    const deleted = r.status === 'removed';
    return {
      id: r.id,
      parentId: r.parentId,
      replyingTo: answered ? replyAuthor(answered) : null,
      text: deleted ? '' : r.text,
      createdAt: r.createdAt,
      ...replyAuthor(r),
      deleted,
      upvotes: r.upvotes,
      upvotedByMe: r.upvotedByMe,
      isMine: r.authorId === ME_AUTHOR_ID,
    };
  };
  /**
   * First-level replies in `sort` order (top: upvotes, then oldest; newest: latest first), each
   * followed by its children oldest first. Removed replies are left out; their children keep the place.
   */
  const threadOf = (postId: string, sort: ReplySort): Reply[] => {
    const rows = db.replies.filter((r) => r.postId === postId);
    const oldestFirst = (a: ReplyRow, b: ReplyRow) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    const firstLevel = rows
      .filter((r) => r.parentId === null)
      .sort(sort === 'top' ? (a, b) => b.upvotes - a.upvotes || oldestFirst(a, b) : (a, b) => oldestFirst(b, a));
    return firstLevel
      .flatMap((top) => [top, ...rows.filter((r) => r.parentId === top.id).sort(oldestFirst)])
      .filter((r) => r.status === 'published')
      .map(toReply);
  };
  /** A published reply in this thread. */
  const findReply = (postId: string, replyId: string): ReplyRow => {
    const row = db.replies.find((r) => r.id === replyId && r.postId === postId && r.status === 'published');
    if (!row) throw new ApiError('not_found', 'This reply was deleted.');
    return row;
  };

  // ---- Notifications (same rules as the backend's notifications module): unread → read, deleted after 7 days ----
  /** Creates a bell item, unless it's mine and I switched its kind off (never created, not just hidden). */
  const notify = (recipientId: string, kind: NotificationKind, subject: NotificationSubject, createdAt: string, read = false) => {
    if (recipientId === ME_AUTHOR_ID && !db.notificationSettings[GROUP_OF_KIND[kind]]) return;
    db.notifications.push({ id: id('n'), recipientId, kind, subject, createdAt, read });
  };
  /** One per reply: to the post author for a first-level reply, else to the author of the reply it answers. Never to yourself. */
  const notifyReply = (r: ReplyRow) => {
    const answered = r.replyToId ? db.replies.find((x) => x.id === r.replyToId) : undefined;
    const recipientId = answered ? answered.authorId : authorOfPost(r.postId);
    if (recipientId !== r.authorId) notify(recipientId, answered ? 'reply_to_reply' : 'reply_to_post', { kind: 'post', postId: r.postId }, r.createdAt);
  };
  /** "Your poll ended": created once, lazily, when the poll author's list is read after `endsAt`. */
  const notifyEndedPolls = (recipientId: string) => {
    for (const p of db.posts) {
      if (p.authorId !== recipientId || p.status !== 'published' || !p.poll || isPollOpen(p.poll)) continue;
      const done = db.notifications.some((n) => n.kind === 'poll_ended' && n.subject.kind === 'post' && n.subject.postId === p.id);
      if (!done) notify(recipientId, 'poll_ended', { kind: 'post', postId: p.id }, p.poll.endsAt);
    }
  };
  /** Items 7 days old are deleted. */
  const dropExpiredNotifications = () => {
    const cutoff = now().getTime() - NOTIFICATION_TTL_MS;
    db.notifications = db.notifications.filter((n) => new Date(n.createdAt).getTime() > cutoff);
  };
  /** Left out once the post it's about was removed. */
  const isNotificationShown = (n: NotificationRow) => n.subject.kind !== 'post' || postOf(n.subject.postId).status === 'published';
  /** Quotes the start of my post (or names my subject) and links to it; never says who did it. */
  const toNotification = ({ id: nid, kind, subject, createdAt, read }: NotificationRow): Notification => {
    const title = NOTIFICATION_TITLES[kind];
    if (subject.kind === 'other') return { id: nid, kind, title, body: subject.body, href: subject.href, createdAt, read };
    const { text } = postOf(subject.postId);
    const body = text.length > NOTIFICATION_BODY_CHARS ? `${text.slice(0, NOTIFICATION_BODY_CHARS)}…` : text;
    return { id: nid, kind, title, body, href: `/post/${subject.postId}`, createdAt, read };
  };

  // Seeded threads get their notifications the same way new replies do: in order of reply.
  [...db.replies].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach((r) => notifyReply(r));
  // Plus one of every other kind, so the bell shows them all.
  seedNotificationSamples().forEach((n) => notify(ME_AUTHOR_ID, n.kind, n.subject, n.createdAt, n.read));

  // ---- Lost & Found (same rules as the backend's lostfound module) ----
  const lostConversationOf = (itemId: string, starterId: string) =>
    db.conversations.find((c) => c.subject.kind === 'lost' && c.subject.itemId === itemId && c.starterId === starterId);
  const toLost = (row: LostRow): LostItem => {
    const { authorId, anonymous, status, ...rest } = row;
    const isMine = authorId === ME_AUTHOR_ID;
    return {
      ...rest,
      status: lostItemStatusAt({ status, createdAt: row.createdAt }, now()),
      author: anonymous ? { kind: 'anonymous' } : namedOf(authorId),
      isMine,
      conversationId: isMine ? null : lostConversationOf(row.id, ME_AUTHOR_ID)?.id ?? null,
    };
  };
  const findLost = (itemId: string): LostRow => {
    const row = db.lost.find((l) => l.id === itemId);
    if (!row) throw new ApiError('not_found', 'This post is gone.');
    return row;
  };

  // ---- Feed order and paging: Hot or New, 20 per page, cursor = the last post's (key, id) ----
  type Keyed = { row: PostRow; key: number };
  const sortKey = (row: PostRow, sort: FeedSort) =>
    sort === 'hot' ? hotScore(row.upvotes, row.createdAt) : new Date(row.createdAt).getTime();
  const toCursor = ({ row, key }: Keyed) => `${key}|${row.id}`;
  /** Strictly after the cursor in feed order (key desc, then id desc), so pages never repeat a post. */
  const isAfter = (cursor: string | undefined) => {
    if (!cursor) return () => true;
    const [rawKey, id] = cursor.split('|');
    const key = Number(rawKey);
    return (k: Keyed) => k.key < key || (k.key === key && k.row.id < id!);
  };

  /** Published posts only: a removed post is gone for everyone. */
  const findPost = (postId: string) => {
    const row = db.posts.find((p) => p.id === postId && p.status === 'published');
    if (!row) throw new ApiError('not_found', 'This post was removed.');
    return row;
  };

  /** Per-account spam limit over a sliding window (an hour by default), like the backend: records the call or throws `rate_limited`. */
  const takeFromLimit = (times: number[], max: number, windowMs = HOUR_MS) => {
    const t = now().getTime();
    const recent = times.filter((x) => t - x < windowMs);
    times.splice(0, times.length, ...recent);
    if (recent.length >= max) {
      const minutes = Math.ceil((recent[0]! + windowMs - t) / 60_000);
      throw new ApiError('rate_limited', `Slow down a bit, try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
    }
    times.push(t);
  };

  // ---- Media (same rules as the backend's media module): each ready photo attaches once, for its purpose ----
  /** The ready photos behind `photoIds`, checked but not used up yet (see `attachMedia`). */
  const readyMedia = (photoIds: string[] | undefined, purpose: MediaPurpose): MediaRow[] => {
    const rows = (photoIds ?? []).map((mediaId) => db.media.get(mediaId));
    if (rows.some((r) => !r || r.used || r.kind !== 'photo' || r.purpose !== purpose)) throw new ApiError('invalid', "A photo didn't upload. Remove it and try again.");
    return rows as MediaRow[];
  };
  /** The ready video and cover behind `CreatePostInput.video`, checked but not used up yet. */
  const readyVideo = (ids: { mediaId: string; posterId: string } | undefined): { video: MediaRow; poster: MediaRow } | null => {
    if (!ids) return null;
    const video = db.media.get(ids.mediaId);
    const poster = db.media.get(ids.posterId);
    const usable = (r: MediaRow | undefined, kind: MediaRow['kind']) => r && !r.used && r.kind === kind && r.purpose === 'post';
    if (!usable(video, 'video') || !usable(poster, 'photo')) throw new ApiError('invalid', "The video didn't upload. Remove it and try again.");
    return { video: video!, poster: poster! };
  };
  const attachMedia = (rows: MediaRow[]): string[] => rows.map((r) => ((r.used = true), r.url));

  // ---- DMs (same rules as the backend's chat module): about a listing, a match or a ride ----
  const authorIdOf = (enrollment: string) => IDENTITIES.find((i) => i.enrollment === enrollment)!.authorId;
  const identityOf = (authorId: string) => IDENTITIES.find((i) => i.authorId === authorId)!;
  const dmsOf = (conversationId: string) => db.dms.filter((m) => m.conversationId === conversationId);
  /** Participants only; anyone else gets the same answer as a missing conversation. */
  const findConversation = (conversationId: string): ConversationRow => {
    const row = db.conversations.find((c) => c.id === conversationId);
    if (!row || (row.starterId !== ME_AUTHOR_ID && row.ownerId !== ME_AUTHOR_ID)) throw new ApiError('not_found', 'This conversation is gone.');
    return row;
  };
  const toDm = (row: DmRow): DmMessage =>
    ({ id: row.id, conversationId: row.conversationId, mine: row.senderId === ME_AUTHOR_ID, text: row.text, sentAt: row.sentAt });
  const toSubject = (row: ConversationRow): Pick<Conversation, 'subject' | 'role' | 'other'> => {
    const iOwn = row.ownerId === ME_AUTHOR_ID;
    const other = identityOf(iOwn ? row.starterId : row.ownerId);
    if (row.subject.kind === 'listing') {
      const { listingId } = row.subject;
      const listing = db.listings.find((l) => l.id === listingId)!;
      return {
        subject: { kind: 'listing', id: listing.id, title: listing.title, pricePaise: listing.pricePaise, status: listing.status },
        role: iOwn ? 'seller' : 'buyer',
        // Buy & Sell: display name and enrollment number. Never the email.
        other: { name: other.firstName, enrollment: other.enrollment },
      };
    }
    if (row.subject.kind === 'lost') {
      const item = toLost(findLost(row.subject.itemId));
      const poster = findLost(row.subject.itemId);
      let shown: Conversation['other'] = { name: other.firstName };
      // The replier sees "Anonymous" for an anonymous post, else the first name.
      if (!iOwn) shown = poster.anonymous ? { name: 'Anonymous', anonymous: true } : { name: other.firstName };
      return {
        subject: { kind: 'lost', id: item.id, itemKind: item.kind, what: item.what, photoUrl: item.photoUrls[0] ?? null, status: item.status },
        role: iOwn ? 'poster' : 'replier',
        other: shown,
      };
    }
    if (row.subject.kind === 'ride') {
      const ride = findRideRow(row.subject.rideId);
      return {
        subject: {
          kind: 'ride', id: ride.id, direction: ride.direction, destination: ride.destination, departAt: ride.departAt,
          seatsTotal: ride.seatsTotal, seatsTaken: seatsTakenOf(ride), status: ride.status,
          request: toJoinRequest(seatRequestOf(ride.id, row.starterId)),
        },
        role: iOwn ? 'organizer' : 'rider',
        // Rides: the first name only.
        other: { name: other.firstName },
      };
    }
    const match = findMatch(row.subject.matchId);
    return {
      subject: {
        kind: 'match', id: match.id, sport: match.sport, startsAt: match.startsAt, playersTotal: match.playersTotal,
        playersIn: playersInOf(match), status: match.status, request: toJoinRequest(requestOf(match.id, row.starterId)),
      },
      role: iOwn ? 'organizer' : 'player',
      // Sports: the display name only.
      other: { name: other.firstName },
    };
  };
  const toConversation = (row: ConversationRow): Conversation => {
    const msgs = dmsOf(row.id);
    const last = msgs.at(-1);
    const unread = msgs.slice(row.readCount[ME_AUTHOR_ID] ?? 0).filter((m) => m.senderId !== ME_AUTHOR_ID).length;
    return {
      id: row.id,
      ...toSubject(row),
      lastMessage: last ? { text: last.text, sentAt: last.sentAt, mine: last.senderId === ME_AUTHOR_ID } : null,
      unread,
      updatedAt: last?.sentAt ?? row.createdAt,
      canReply: canReply(row),
    };
  };
  /**
   * Ride DMs: once the ride isn't open, only the DMs with accepted riders stay writable (both sides);
   * a DM with a former host is read-only for both. Match DMs: read-only once the DM's organizer has
   * handed the game over. Every other DM is always writable.
   */
  const canReply = (row: ConversationRow): boolean => {
    if (row.subject.kind === 'match') return row.ownerId === findMatch(row.subject.matchId).organizerId;
    if (row.subject.kind !== 'ride') return true;
    const ride = findRideRow(row.subject.rideId);
    if (row.ownerId !== ride.ownerId) return false;
    return ride.status === 'open' || seatRequestOf(ride.id, row.starterId)?.status === 'accepted';
  };
  /** I start a DM (as buyer / player / rider) with the owner (seller / organizer / ride owner). */
  const startConversation = (subject: ConversationRow['subject'], ownerId: string): ConversationRow => {
    const row: ConversationRow = { id: id('dm'), subject, starterId: ME_AUTHOR_ID, ownerId, createdAt: now().toISOString(), readCount: {} };
    db.conversations.push(row);
    return row;
  };

  // ---- Sports (same rules as the backend's sports module) ----
  const requestOf = (matchId: string, playerId: string) => db.joinRequests.find((r) => r.matchId === matchId && r.playerId === playerId);
  /** A DM about this match between a player and one organizer (current or former). */
  const matchDmOf = (matchId: string, playerId: string, organizerId: string) =>
    db.conversations.find((c) => c.subject.kind === 'match' && c.subject.matchId === matchId && c.starterId === playerId && c.ownerId === organizerId);
  /** My DM with the game's current organizer (one per match, player and organizer). */
  const matchConversationOf = (match: MatchRow, playerId: string) => matchDmOf(match.id, playerId, match.organizerId);
  /** Recruiting or full, and not more than 2 h past its start: listed, and its group chat is writable. */
  const isUpcoming = (m: MatchRow) =>
    (m.status === 'recruiting' || m.status === 'full') && new Date(m.startsAt).getTime() + MATCH_LIST_GRACE_MS > now().getTime();
  /** Recruiting or full and not started yet: players can be removed and anyone in it can leave. */
  const isBeforeStart = (m: MatchRow) =>
    (m.status === 'recruiting' || m.status === 'full') && new Date(m.startsAt).getTime() > now().getTime();
  /** Accepted players in the order they were accepted (the first one becomes the organizer if the organizer leaves). */
  const acceptedPlayers = (matchId: string) =>
    db.joinRequests
      .filter((r) => r.matchId === matchId && r.status === 'accepted')
      .map((r, i) => ({ r, i }))
      .sort((a, b) => (a.r.decidedAt ?? '').localeCompare(b.r.decidedAt ?? '') || a.i - b.i)
      .map(({ r }) => r);
  /** The organizer, the guests they bring, and accepted players. */
  const playersInOf = (m: MatchRow) => m.playersAlreadyIn + acceptedPlayers(m.id).length;
  /** The organizer and accepted players: the group chat's members. Derived, never stored. */
  const isMatchMember = (m: MatchRow, authorId: string) =>
    m.organizerId === authorId || requestOf(m.id, authorId)?.status === 'accepted';
  /** Organizer first, then players in the order they were accepted. First names only; `requestId` for the organizer's eyes only. */
  const matchMembers = (m: MatchRow): MatchMember[] => {
    const iOrganize = m.organizerId === ME_AUTHOR_ID;
    return [
      { name: identityOf(m.organizerId).firstName, isOrganizer: true, isMe: iOrganize },
      ...acceptedPlayers(m.id).map((r) => ({
        name: identityOf(r.playerId).firstName,
        isOrganizer: false,
        isMe: r.playerId === ME_AUTHOR_ID,
        ...(iOrganize ? { requestId: r.id } : {}),
      })),
    ];
  };
  const toMatch = (row: MatchRow): Match => {
    const { organizerId, playersAlreadyIn, createdAt: _createdAt, ...rest } = row;
    const isMine = organizerId === ME_AUTHOR_ID;
    const status = isMine ? undefined : requestOf(row.id, ME_AUTHOR_ID)?.status;
    const myRequest = status === undefined || status === 'withdrawn' || status === 'left' || status === 'promoted' ? 'none' : status;
    return {
      ...rest,
      playersIn: playersInOf(row),
      // First names only: never an enrollment number or email.
      organizer: { name: identityOf(organizerId).firstName },
      members: matchMembers(row),
      guests: Math.max(0, playersAlreadyIn - 1),
      isMine,
      myRequest,
      conversationId: isMine ? null : matchConversationOf(row, ME_AUTHOR_ID)?.id ?? null,
      inGroupChat: row.status !== 'cancelled' && (isMine || myRequest === 'accepted'),
    };
  };
  function findMatch(matchId: string): MatchRow {
    const row = db.matches.find((m) => m.id === matchId);
    if (!row) throw new ApiError('not_found', 'This match is gone.');
    return row;
  }
  /** Get-or-create my DM with the current organizer about this match. */
  const matchConversation = (match: MatchRow): ConversationRow =>
    matchConversationOf(match, ME_AUTHOR_ID) ?? startConversation({ kind: 'match', matchId: match.id }, match.organizerId);
  /** Rings a player's bell about the organizer's decision, linking their DM with that organizer (who may have just left). */
  const tellPlayer = (kind: 'match_declined' | 'match_removed', match: MatchRow, organizerId: string, playerId: string) => {
    const dm = matchDmOf(match.id, playerId, organizerId);
    notify(playerId, kind, { kind: 'other', body: match.sport, href: dm ? `/messages/${dm.id}` : `/games/${match.id}` }, now().toISOString());
  };

  // ---- Game group chats (sports module): members = organizer + accepted players, derived from the match ----
  const addMatchEvent = (matchId: string, authorId: string, kind: Exclude<MatchChatRow['kind'], 'text'>, at = now()) =>
    db.matchChat.push({ id: id('mc'), matchId, authorId, kind, text: null, sentAt: at.toISOString() });
  const matchLinesOf = (matchId: string) => db.matchChat.filter((m) => m.matchId === matchId);
  const toMatchChatMessage = (m: MatchChatRow): MatchChatMessage => ({
    id: m.id, matchId: m.matchId, kind: m.kind, from: identityOf(m.authorId).firstName, mine: m.authorId === ME_AUTHOR_ID, text: m.text, sentAt: m.sentAt,
  });
  /** Members only; anyone else (and a cancelled game) gets the same answer as a missing chat. */
  const findChatMatch = (matchId: string): MatchRow => {
    const match = db.matches.find((m) => m.id === matchId);
    if (!match || match.status === 'cancelled' || !isMatchMember(match, ME_AUTHOR_ID)) throw new ApiError('not_found', 'This chat is gone.');
    return match;
  };
  const toMatchChat = (match: MatchRow): MatchChat => {
    const lines = matchLinesOf(match.id);
    const last = lines.at(-1);
    const cursor = db.matchChatReads[`${match.id}:${ME_AUTHOR_ID}`];
    return {
      matchId: match.id,
      match: { sport: match.sport, startsAt: match.startsAt, playersTotal: match.playersTotal, playersIn: playersInOf(match), status: match.status },
      members: matchMembers(match),
      amOrganizer: match.organizerId === ME_AUTHOR_ID,
      lastMessage: last ? toMatchChatMessage(last) : null,
      unread: lines.filter((m) => m.authorId !== ME_AUTHOR_ID && (cursor === undefined || m.sentAt > cursor)).length,
      updatedAt: last?.sentAt ?? match.createdAt,
      canSend: isUpcoming(match),
    };
  };

  // ---- Rides (same rules as the backend's rides module) ----
  const seatRequestOf = (rideId: string, riderId: string) => db.seatRequests.find((r) => r.rideId === rideId && r.riderId === riderId);
  function toJoinRequest(r: Pick<SeatRequestRow, 'id' | 'status' | 'declinedBecauseFull' | 'declinedBecauseHostLeft'> | undefined): JoinRequest | null {
    return r
      ? {
          id: r.id,
          status: r.status,
          ...(r.declinedBecauseFull ? { declinedBecauseFull: true } : {}),
          ...(r.declinedBecauseHostLeft ? { declinedBecauseHostLeft: true } : {}),
        }
      : null;
  }
  /** Accepted riders in the order they were accepted (the first one becomes the host if the host leaves). */
  const acceptedRiders = (rideId: string) =>
    db.seatRequests
      .filter((r) => r.rideId === rideId && r.status === 'accepted')
      .map((r, i) => ({ r, i }))
      .sort((a, b) => (a.r.decidedAt ?? '').localeCompare(b.r.decidedAt ?? '') || a.i - b.i)
      .map(({ r }) => r);
  /** The owner plus accepted riders. */
  const seatsTakenOf = (ride: RideRow) => 1 + acceptedRiders(ride.id).length;
  /** My DM with the ride's current host (one per ride, rider and host). */
  const rideConversationOf = (ride: RideRow, riderId: string) =>
    db.conversations.find((c) => c.subject.kind === 'ride' && c.subject.rideId === ride.id && c.starterId === riderId && c.ownerId === ride.ownerId);
  /** Open, full or closed, and not more than 2 h past departure. */
  const isUpcomingRide = (r: RideRow) =>
    r.status !== 'cancelled' && r.status !== 'completed' && new Date(r.departAt).getTime() + RIDE_LIST_GRACE_MS > now().getTime();
  /** Still on and not departed yet: riders can be removed and anyone in it can leave. */
  const isLeavable = (r: RideRow) =>
    (r.status === 'open' || r.status === 'full' || r.status === 'closed') && new Date(r.departAt).getTime() > now().getTime();
  /** The host and accepted riders: the group chat's members. Derived, never stored. */
  const isRideMember = (ride: RideRow, authorId: string) =>
    ride.ownerId === authorId || seatRequestOf(ride.id, authorId)?.status === 'accepted';
  /** Host first, then riders in the order they were accepted. First names only; `requestId` for the host's eyes only. */
  const rideMembers = (ride: RideRow): RideMember[] => {
    const iHost = ride.ownerId === ME_AUTHOR_ID;
    return [
      { name: identityOf(ride.ownerId).firstName, isOrganizer: true, isMe: iHost },
      ...acceptedRiders(ride.id).map((r) => ({
        name: identityOf(r.riderId).firstName,
        isOrganizer: false,
        isMe: r.riderId === ME_AUTHOR_ID,
        ...(iHost ? { requestId: r.id } : {}),
      })),
    ];
  };
  const toRide = (row: RideRow): Ride => {
    const { ownerId, createdAt: _createdAt, ...rest } = row;
    const isMine = ownerId === ME_AUTHOR_ID;
    const status = isMine ? undefined : seatRequestOf(row.id, ME_AUTHOR_ID)?.status;
    return {
      ...rest,
      // First names only: never an enrollment number, course, year or email.
      members: rideMembers(row),
      isMine,
      myRequest: status === undefined || status === 'withdrawn' || status === 'left' || status === 'promoted' ? 'none' : status,
      conversationId: isMine ? null : rideConversationOf(row, ME_AUTHOR_ID)?.id ?? null,
      inGroupChat: isRideMember(row, ME_AUTHOR_ID),
    };
  };
  function findRideRow(rideId: string): RideRow {
    const row = db.rides.find((r) => r.id === rideId);
    if (!row) throw new ApiError('not_found', 'This ride is gone.');
    return row;
  }

  // ---- Ride group chats (rides module): members = host + accepted riders, derived from the ride ----
  const addRideEvent = (rideId: string, authorId: string, kind: Exclude<RideChatRow['kind'], 'text'>) =>
    db.rideChat.push({ id: id('rc'), rideId, authorId, kind, text: null, sentAt: now().toISOString() });
  const chatLinesOf = (rideId: string) => db.rideChat.filter((m) => m.rideId === rideId);
  const toRideChatMessage = (m: RideChatRow): RideChatMessage => ({
    id: m.id, rideId: m.rideId, kind: m.kind, from: identityOf(m.authorId).firstName, mine: m.authorId === ME_AUTHOR_ID, text: m.text, sentAt: m.sentAt,
  });
  /** Writable while the ride is on and not more than 2 h past departure. */
  const canSendInChat = (ride: RideRow) =>
    (ride.status === 'open' || ride.status === 'full' || ride.status === 'closed') && new Date(ride.departAt).getTime() + RIDE_LIST_GRACE_MS > now().getTime();
  /** Members only; anyone else (and a cancelled ride) gets the same answer as a missing chat. */
  const findChatRide = (rideId: string): RideRow => {
    const ride = db.rides.find((r) => r.id === rideId);
    if (!ride || ride.status === 'cancelled' || !isRideMember(ride, ME_AUTHOR_ID)) throw new ApiError('not_found', 'This chat is gone.');
    return ride;
  };
  const toRideChat = (ride: RideRow): RideChat => {
    const lines = chatLinesOf(ride.id);
    const last = lines.at(-1);
    const cursor = db.rideChatReads[`${ride.id}:${ME_AUTHOR_ID}`];
    return {
      rideId: ride.id,
      ride: {
        direction: ride.direction, destination: ride.destination, departAt: ride.departAt,
        seatsTotal: ride.seatsTotal, seatsTaken: seatsTakenOf(ride), status: ride.status,
      },
      members: rideMembers(ride),
      amHost: ride.ownerId === ME_AUTHOR_ID,
      lastMessage: last ? toRideChatMessage(last) : null,
      unread: lines.filter((m) => m.authorId !== ME_AUTHOR_ID && (cursor === undefined || m.sentAt > cursor)).length,
      updatedAt: last?.sentAt ?? ride.createdAt,
      canSend: canSendInChat(ride),
    };
  };

  const signInOk = (fullName: string | null): SignInResult => {
    db.pending = { kind: 'student', fullName, enrollment: self.enrollment, course: self.course, year: self.year };
    return { ok: true, details: db.pending };
  };

  const signOut = () => {
    db.me = null;
    writeSession(false);
    return wait(undefined);
  };

  return {
    auth: {
      getMe: () => wait(db.me),
      getPendingDetails: () => wait(db.pending),
      /** Simulated Microsoft account picker → verifies the account is in Bennett's directory. */
      microsoft: {
        kind: 'simulated',
        pick: (account) =>
          account.toLowerCase().endsWith(UNIVERSITY_DOMAIN) ? wait(signInOk(self.fullName)) : wait<SignInResult>({ ok: false, reason: 'personal_account' }),
      },
      confirmDetails: ({ fullName }) => {
        if (!db.pending) return fail('forbidden', 'Sign in first');
        db.me = buildMe(fullName.trim());
        db.pending = null;
        writeSession(true);
        return wait(db.me);
      },
      signOut,
      signOutEverywhere: signOut,
    },

    feed: {
      list: ({ sort, flair, q }, cursor) => {
        const needle = q?.trim().toLowerCase();
        const keyed = db.posts
          .filter((p) => p.status === 'published')
          .filter((p) => flair === 'all' || p.flair === flair)
          .filter((p) => !needle || p.text.toLowerCase().includes(needle))
          .map((row) => ({ row, key: sortKey(row, sort) }))
          .sort((a, b) => b.key - a.key || (a.row.id < b.row.id ? 1 : -1))
          .filter(isAfter(cursor));
        const page = keyed.slice(0, FEED_PAGE_SIZE);
        const nextCursor = keyed.length > FEED_PAGE_SIZE ? toCursor(page.at(-1)!) : null;
        return wait({ posts: page.map(({ row }) => toPost(row)), nextCursor, asOf: now().toISOString() });
      },
      get: async (postId) => wait(toPost(findPost(postId))),
      create: async (input) => {
        const me = requireMe();
        const photos = readyMedia(input.photoIds, 'post');
        const video = readyVideo(input.video);
        if ([photos.length > 0, video !== null, input.pollOptions !== undefined].filter(Boolean).length > 1) {
          throw new ApiError('invalid', 'A post has photos, a video or a poll, only one of them.');
        }
        takeFromLimit(db.postTimes, FEED_LIMITS.postsPerHour);
        const photoUrls = attachMedia(photos);
        const [videoUrl, posterUrl] = video ? attachMedia([video.video, video.poster]) : [];
        const row: PostRow = {
          id: id('p'), status: 'published', authorId: ME_AUTHOR_ID,
          // Staff and faculty have no enrollment number to show.
          anonymous: input.anonymous || me.kind !== 'student',
          flair: input.flair, text: input.text.trim(),
          createdAt: now().toISOString(), imageLabel: input.imageLabel, upvotes: 0, upvotedByMe: false,
          media: photoUrls.length
            ? { kind: 'photos', photos: photoUrls.map((url, i) => ({ url, alt: `Photo ${i + 1} of ${photoUrls.length}` })) }
            : video && videoUrl && posterUrl
              ? { kind: 'video', url: videoUrl, posterUrl, durationSec: video.video.durationSec ?? 0, alt: 'Video' }
              : undefined,
          poll: input.pollOptions
            ? {
                endsAt: new Date(now().getTime() + (input.pollDays ?? 1) * 24 * HOUR_MS).toISOString(),
                options: input.pollOptions.map((label, i) => ({ id: `o${i + 1}`, label, votes: 0 })),
              }
            : undefined,
        };
        db.posts.unshift(row);
        return wait(toPost(row));
      },
      setUpvote: async (postId, upvoted) => {
        requireMe();
        takeFromLimit(db.upvoteTimes, FEED_LIMITS.upvotesPerHour);
        const row = findPost(postId);
        if (row.upvotedByMe !== upvoted) {
          row.upvotedByMe = upvoted;
          row.upvotes += upvoted ? 1 : -1;
        }
        return wait(toPost(row));
      },
      setSaved: async (postId, saved) => {
        requireMe();
        const row = findPost(postId);
        const was = db.savedPostIds.includes(postId);
        if (saved && !was) db.savedPostIds.unshift(postId);
        if (!saved && was) db.savedPostIds = db.savedPostIds.filter((pid) => pid !== postId);
        return wait(toPost(row));
      },
      remove: async (postId) => {
        requireMe();
        const row = findPost(postId);
        if (row.authorId !== ME_AUTHOR_ID) throw new ApiError('forbidden', 'Only the author can delete this post.');
        row.status = 'removed'; // replies stay in the data
        return wait(undefined);
      },
      saved: async () => {
        requireMe();
        const rows = db.savedPostIds.flatMap((pid) => db.posts.filter((p) => p.id === pid && p.status === 'published'));
        return wait(rows.slice(0, MY_LISTS_MAX).map(toPost));
      },
      newCount: async ({ flair }, since) => {
        const after = new Date(since).getTime();
        const count = db.posts.filter(
          (p) => p.status === 'published' && (flair === 'all' || p.flair === flair) && new Date(p.createdAt).getTime() > after,
        ).length;
        return wait(count);
      },
      mine: async () => {
        requireMe();
        const rows = db.posts
          .filter((p) => p.authorId === ME_AUTHOR_ID && p.status === 'published')
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return wait(rows.slice(0, MY_LISTS_MAX).map(toPost));
      },
      // Poll vote: not_voted → voted, once and final; none after the poll closes.
      vote: async (postId, optionId) => {
        requireMe();
        const row = findPost(postId);
        if (!row.poll) throw new ApiError('invalid', 'This post has no poll.');
        if (!isPollOpen(row.poll)) throw new ApiError('conflict', 'This poll has closed.');
        if (row.poll.myVote) throw new ApiError('conflict', 'You already voted.');
        const option = row.poll.options.find((o) => o.id === optionId);
        if (!option) throw new ApiError('invalid', 'Pick one of the options.');
        option.votes += 1;
        row.poll.myVote = optionId;
        return wait(toPost(row));
      },
      replies: async (postId, sort) => {
        findPost(postId);
        return wait(threadOf(postId, sort));
      },
      reply: async (postId, input) => {
        const me = requireMe();
        findPost(postId);
        // Like the backend: any reply of this thread can be answered, even a deleted one.
        const answered = input.replyToId ? db.replies.find((r) => r.id === input.replyToId && r.postId === postId) : null;
        if (answered === undefined) throw new ApiError('invalid', "That reply isn't in this thread.");
        takeFromLimit(db.replyTimes, FEED_LIMITS.repliesPerHour);
        const row: ReplyRow = {
          id: id('r'), postId, replyToId: answered?.id ?? null, parentId: answered ? answered.parentId ?? answered.id : null,
          authorId: ME_AUTHOR_ID,
          // Staff and faculty have no enrollment number to show.
          anonymous: input.anonymous || me.kind !== 'student',
          status: 'published', text: input.text.trim(), createdAt: now().toISOString(), upvotes: 0, upvotedByMe: false,
        };
        db.replies.push(row);
        notifyReply(row);
        return wait(toReply(row));
      },
      setReplyUpvote: async (postId, replyId, upvoted) => {
        requireMe();
        takeFromLimit(db.upvoteTimes, FEED_LIMITS.upvotesPerHour);
        findPost(postId);
        const row = findReply(postId, replyId);
        if (row.upvotedByMe !== upvoted) {
          row.upvotedByMe = upvoted;
          row.upvotes += upvoted ? 1 : -1;
        }
        return wait(toReply(row));
      },
      // Reply: published → removed, author only. It leaves the thread; replies under it stay.
      removeReply: async (postId, replyId) => {
        requireMe();
        findPost(postId);
        const row = findReply(postId, replyId);
        if (row.authorId !== ME_AUTHOR_ID) throw new ApiError('forbidden', 'Only the author can delete this reply.');
        row.status = 'removed';
        return wait(undefined);
      },
    },

    notifications: {
      // Mine only, newest first (the latest created first on a tie), removed posts and items past 7 days left out.
      list: async () => {
        requireMe();
        dropExpiredNotifications();
        notifyEndedPolls(ME_AUTHOR_ID);
        const mine = db.notifications
          .filter((n) => n.recipientId === ME_AUTHOR_ID && isNotificationShown(n))
          .reverse()
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return wait(mine.slice(0, NOTIFICATIONS_MAX).map(toNotification));
      },
      markAllRead: async () => {
        requireMe();
        db.notifications.forEach((n) => {
          if (n.recipientId === ME_AUTHOR_ID) n.read = true;
        });
        return wait(undefined);
      },
    },

    rides: {
      list: () => wait(db.rides.filter(isUpcomingRide).sort((a, b) => a.departAt.localeCompare(b.departAt)).map(toRide)),
      get: async (rideId) => wait(toRide(findRideRow(rideId))),
      create: async (input) => {
        requireMe();
        const row: RideRow = {
          id: id('ride'), ...input, status: input.seatsTotal <= 1 ? 'full' : 'open', ownerId: ME_AUTHOR_ID, createdAt: now().toISOString(),
        };
        db.rides.push(row);
        return wait(toRide(row));
      },
      // Seat request: (none) / declined / withdrawn / left / promoted → requested while open. Idempotent
      // while requested or accepted. Removed is final. The DM is with the current host.
      requestSeat: async (rideId) => {
        requireMe();
        const ride = findRideRow(rideId);
        if (ride.ownerId === ME_AUTHOR_ID) return fail('forbidden', "You can't ask for a seat on your own ride.");
        const existing = seatRequestOf(ride.id, ME_AUTHOR_ID);
        if (existing?.status === 'removed') return fail('forbidden', 'The host removed you from this ride');
        const convo = rideConversationOf(ride, ME_AUTHOR_ID);
        if (convo && (existing?.status === 'requested' || existing?.status === 'accepted')) return wait({ conversationId: convo.id });
        if (ride.status !== 'open' || !isUpcomingRide(ride)) return fail('conflict', 'This ride is no longer taking requests.');
        const row = convo ?? startConversation({ kind: 'ride', rideId: ride.id }, ride.ownerId);
        if (existing) {
          existing.status = 'requested';
          delete existing.decidedAt;
          delete existing.declinedBecauseFull;
          delete existing.declinedBecauseHostLeft;
        } else {
          db.seatRequests.push({ id: id('sr'), rideId: ride.id, riderId: ME_AUTHOR_ID, status: 'requested' });
        }
        return wait({ conversationId: row.id });
      },
      // Host only: requested → accepted (takes a seat and joins the group chat; the last one makes the
      // ride full and auto-declines every other waiting request) or → declined.
      decideRequest: async (requestId, decision) => {
        requireMe();
        const request = db.seatRequests.find((r) => r.id === requestId);
        const ride = request && db.rides.find((r) => r.id === request.rideId);
        if (!request || !ride || ride.ownerId !== ME_AUTHOR_ID) return fail('not_found', 'This request is gone.');
        if (request.status !== 'requested') return fail('conflict', 'This request was already answered or withdrawn.');
        if (decision === 'decline') {
          request.status = 'declined';
          request.decidedAt = now().toISOString();
          return wait(undefined);
        }
        if (ride.status !== 'open') return fail('conflict', 'All seats are already taken.');
        request.status = 'accepted';
        request.decidedAt = now().toISOString();
        addRideEvent(ride.id, request.riderId, 'joined');
        if (seatsTakenOf(ride) >= ride.seatsTotal) {
          ride.status = 'full';
          for (const other of db.seatRequests) {
            if (other.rideId === ride.id && other.status === 'requested') {
              other.status = 'declined';
              other.declinedBecauseFull = true;
            }
          }
        }
        return wait(undefined);
      },
      // Rider only: requested → withdrawn.
      withdrawRequest: async (requestId) => {
        requireMe();
        const request = db.seatRequests.find((r) => r.id === requestId);
        if (!request || request.riderId !== ME_AUTHOR_ID) return fail('not_found', 'This request is gone.');
        if (request.status !== 'requested') return fail('conflict', 'This request was already answered.');
        request.status = 'withdrawn';
        return wait(undefined);
      },
      // Host only: accepted → removed (final). Frees the seat (full → open; closed stays closed), and
      // the rider leaves the group chat at once. Their bell links their DM with me.
      removeRider: async (requestId) => {
        requireMe();
        const request = db.seatRequests.find((r) => r.id === requestId);
        const ride = request && db.rides.find((r) => r.id === request.rideId);
        if (!request || !ride || ride.ownerId !== ME_AUTHOR_ID) return fail('not_found', 'This rider is gone.');
        if (request.status !== 'accepted') return fail('conflict', "They're not in this ride.");
        if (!isLeavable(ride)) return fail('conflict', 'This ride has already left.');
        request.status = 'removed';
        if (ride.status === 'full') ride.status = 'open';
        addRideEvent(ride.id, request.riderId, 'removed');
        const dm = rideConversationOf(ride, request.riderId);
        notify(request.riderId, 'ride_removed', { kind: 'other', body: ride.destination, href: dm ? `/messages/${dm.id}` : `/rides/${ride.id}` }, now().toISOString());
        return wait(undefined);
      },
      // Before departure. A rider: accepted → left (frees the seat; full → open). The host: the rider
      // accepted first becomes the host (accepted → promoted, so full → open), or with nobody else the
      // ride is cancelled; either way every waiting request is declined (declinedBecauseHostLeft).
      leave: async (rideId) => {
        requireMe();
        const ride = findRideRow(rideId);
        if (ride.ownerId === ME_AUTHOR_ID) {
          if (!isLeavable(ride)) return fail('conflict', 'This ride has already left.');
          const oldHostDm = (riderId: string) =>
            db.conversations.find((c) => c.subject.kind === 'ride' && c.subject.rideId === ride.id && c.starterId === riderId && c.ownerId === ME_AUTHOR_ID);
          for (const waiting of db.seatRequests) {
            if (waiting.rideId !== ride.id || waiting.status !== 'requested') continue;
            waiting.status = 'declined';
            waiting.declinedBecauseHostLeft = true;
            waiting.decidedAt = now().toISOString();
            const dm = oldHostDm(waiting.riderId);
            notify(waiting.riderId, 'ride_declined', { kind: 'other', body: ride.destination, href: dm ? `/messages/${dm.id}` : `/rides/${ride.id}` }, now().toISOString());
          }
          const [next] = acceptedRiders(ride.id);
          if (!next) {
            ride.status = 'cancelled';
            return wait(undefined);
          }
          next.status = 'promoted';
          ride.ownerId = next.riderId;
          if (ride.status === 'full') ride.status = 'open';
          addRideEvent(ride.id, ME_AUTHOR_ID, 'left');
          addRideEvent(ride.id, next.riderId, 'host');
          return wait(undefined);
        }
        const request = seatRequestOf(ride.id, ME_AUTHOR_ID);
        if (!request || request.status !== 'accepted') return fail('conflict', "You're not in this ride.");
        if (!isLeavable(ride)) return fail('conflict', 'This ride has already left.');
        request.status = 'left';
        if (ride.status === 'full') ride.status = 'open';
        addRideEvent(ride.id, ME_AUTHOR_ID, 'left');
        return wait(undefined);
      },
      mine: async () => {
        requireMe();
        const mine = db.rides.filter((r) => isUpcomingRide(r) && isRideMember(r, ME_AUTHOR_ID));
        return wait(mine.sort((a, b) => a.departAt.localeCompare(b.departAt)).map(toRide));
      },
      chats: async () => {
        requireMe();
        const cutoff = now().getTime() - RIDE_CHAT_LISTED_MS;
        const mine = db.rides
          .filter((r) => r.status !== 'cancelled' && isRideMember(r, ME_AUTHOR_ID) && new Date(r.departAt).getTime() > cutoff)
          .map(toRideChat);
        return wait(mine.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      },
      chat: async (rideId) => {
        requireMe();
        return wait(toRideChat(findChatRide(rideId)));
      },
      chatMessages: async (rideId) => {
        requireMe();
        const ride = findChatRide(rideId);
        const lines = chatLinesOf(ride.id);
        const newest = lines.at(-1);
        if (newest) db.rideChatReads[`${ride.id}:${ME_AUTHOR_ID}`] = newest.sentAt; // reading moves my cursor to the newest
        return wait(lines.map(toRideChatMessage));
      },
      sendChat: async (rideId, text) => {
        requireMe();
        const ride = findChatRide(rideId);
        if (!canSendInChat(ride)) return fail('conflict', 'This ride has left. The chat is read-only now.');
        const parsed = sendRideChatInput.safeParse({ text });
        if (!parsed.success) return fail('invalid', 'Write a message first.');
        const line: RideChatRow = { id: id('rc'), rideId: ride.id, authorId: ME_AUTHOR_ID, kind: 'text', text: parsed.data.text, sentAt: now().toISOString() };
        db.rideChat.push(line);
        db.rideChatReads[`${ride.id}:${ME_AUTHOR_ID}`] = line.sentAt;
        return wait(toRideChatMessage(line));
      },
    },

    market: {
      list: () => {
        const at = now();
        return wait(db.listings.filter((l) => isListingVisible(l, at)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      },
      create: async ({ photoIds, ...input }) => {
        const me = requireMe();
        // Buy & Sell is never anonymous: the seller is always the enrollment number.
        if (!me.enrollment) return fail('forbidden', 'Buy & Sell needs an enrollment number.');
        const photoUrls = attachMedia(readyMedia(photoIds, 'listing'));
        const listing: Listing = {
          id: id('s'), ...input, photoUrls, seller: me.enrollment, status: 'active', createdAt: now().toISOString(), isMine: true,
        };
        db.listings.unshift(listing);
        return wait(listing);
      },
      // Listing: active → sold, seller only. `soldAt` starts the 3-day SOLD window.
      markSold: async (listingId) => {
        requireMe();
        const listing = db.listings.find((l) => l.id === listingId);
        if (!listing) return fail('not_found', 'This listing is gone.');
        if (!listing.isMine) return fail('forbidden', 'Only the seller can mark this sold.');
        if (listing.status !== 'active') return fail('conflict', 'This listing is no longer active.');
        listing.status = 'sold';
        listing.soldAt = now().toISOString();
        return wait(listing);
      },
      // DM conversation: get-or-create per (listing, buyer); never with yourself; new ones only while active.
      messageSeller: async (listingId) => {
        requireMe();
        const listing = db.listings.find((l) => l.id === listingId);
        if (!listing) return fail('not_found', 'This listing is gone.');
        if (listing.isMine) return fail('forbidden', "You can't message yourself about your own listing.");
        const existing = db.conversations.find(
          (c) => c.subject.kind === 'listing' && c.subject.listingId === listingId && c.starterId === ME_AUTHOR_ID,
        );
        if (existing) return wait({ conversationId: existing.id });
        if (listing.status !== 'active') return fail('conflict', 'This item is no longer available.');
        const row = startConversation({ kind: 'listing', listingId }, authorIdOf(listing.seller));
        return wait({ conversationId: row.id });
      },
    },

    messages: {
      list: async () => {
        requireMe();
        // Same rule as the backend: a chat I deleted stays out until the other person writes after that.
        const shown = (c: (typeof db.conversations)[number]) => {
          const at = hiddenAt.get(c.id);
          return !at || dmsOf(c.id).some((m) => m.senderId !== ME_AUTHOR_ID && m.sentAt > at);
        };
        const mine = db.conversations.filter((c) => (c.starterId === ME_AUTHOR_ID || c.ownerId === ME_AUTHOR_ID) && shown(c)).map(toConversation);
        return wait(mine.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      },
      hide: async (conversationId) => {
        requireMe();
        const row = findConversation(conversationId);
        const c = toConversation(row);
        const waiting = (c.subject.kind === 'ride' || c.subject.kind === 'match') && c.role === 'organizer' && c.subject.request?.status === 'requested';
        if (waiting) return fail('conflict', 'Accept or decline the request first.');
        hiddenAt.set(row.id, now().toISOString());
        readBeforeHide.set(row.id, row.readCount[ME_AUTHOR_ID] ?? 0);
        row.readCount[ME_AUTHOR_ID] = dmsOf(row.id).length;
        return wait(undefined);
      },
      restore: async (conversationId) => {
        requireMe();
        const row = findConversation(conversationId);
        const before = readBeforeHide.get(row.id);
        if (hiddenAt.delete(row.id) && before !== undefined) row.readCount[ME_AUTHOR_ID] = before;
        readBeforeHide.delete(row.id);
        return wait(undefined);
      },
      get: async (conversationId) => wait(toConversation(findConversation(conversationId))),
      messages: async (conversationId) => {
        const row = findConversation(conversationId);
        const msgs = dmsOf(row.id);
        row.readCount[ME_AUTHOR_ID] = msgs.length; // reading moves my read cursor to the end
        return wait(msgs.map(toDm));
      },
      send: async (conversationId, text) => {
        const row = findConversation(conversationId);
        if (!canReply(row)) {
          return fail('conflict', row.subject.kind === 'match' ? 'This game has a new organizer. This chat is read-only now.' : 'This ride is full. Only riders in it can message.');
        }
        const parsed = sendDmInput.safeParse({ text });
        if (!parsed.success) return fail('invalid', 'Write a message first.');
        const msg: DmRow = { id: id('d'), conversationId: row.id, senderId: ME_AUTHOR_ID, text: parsed.data.text, sentAt: now().toISOString() };
        db.dms.push(msg);
        row.readCount[ME_AUTHOR_ID] = dmsOf(row.id).length;
        return wait(toDm(msg));
      },
    },

    sports: {
      list: () => wait(db.matches.filter(isUpcoming).map(toMatch).sort(compareMatches)),
      get: async (matchId) => wait(toMatch(findMatch(matchId))),
      create: async (input) => {
        requireMe();
        const row: MatchRow = {
          id: id('m'), sport: input.sport, startsAt: input.startsAt, playersTotal: input.playersTotal,
          playersAlreadyIn: input.playersAlreadyIn, status: 'recruiting', organizerId: ME_AUTHOR_ID, createdAt: now().toISOString(),
        };
        db.matches.push(row);
        return wait(toMatch(row));
      },
      // Join request: (none) / declined / withdrawn / left / promoted → requested while recruiting.
      // Idempotent while requested or accepted. Removed is final. The DM is with the current organizer.
      requestToJoin: async (matchId) => {
        requireMe();
        const match = findMatch(matchId);
        if (match.organizerId === ME_AUTHOR_ID) return fail('forbidden', "You can't join your own game.");
        const existing = requestOf(match.id, ME_AUTHOR_ID);
        if (existing?.status === 'removed') return fail('forbidden', 'The organizer removed you from this game');
        if (existing?.status === 'requested' || existing?.status === 'accepted') {
          return wait({ conversationId: matchConversation(match).id });
        }
        if (!isUpcoming(match)) return fail('conflict', 'This game has already happened or was cancelled.');
        if (match.status !== 'recruiting') return fail('conflict', 'This game is full.');
        const convo = matchConversation(match);
        if (existing) {
          existing.status = 'requested';
          delete existing.decidedAt;
          delete existing.declinedBecauseHostLeft;
        } else {
          db.joinRequests.push({ id: id('jr'), matchId: match.id, playerId: ME_AUTHOR_ID, status: 'requested' });
        }
        return wait({ conversationId: convo.id });
      },
      // A DM without a request (e.g. the match is full). Upcoming only, unless one already exists.
      messageOrganizer: async (matchId) => {
        requireMe();
        const match = findMatch(matchId);
        if (match.organizerId === ME_AUTHOR_ID) return fail('forbidden', "You can't message yourself about your own game.");
        const existing = matchConversationOf(match, ME_AUTHOR_ID);
        if (existing) return wait({ conversationId: existing.id });
        if (!isUpcoming(match)) return fail('conflict', 'This game has already happened or was cancelled.');
        return wait({ conversationId: matchConversation(match).id });
      },
      // Organizer only: requested → accepted (fills a spot and joins the group chat; the last one
      // makes the match full) or → declined.
      decideRequest: async (requestId, decision) => {
        requireMe();
        const request = db.joinRequests.find((r) => r.id === requestId);
        const match = request && db.matches.find((m) => m.id === request.matchId);
        if (!request || !match || match.organizerId !== ME_AUTHOR_ID) return fail('not_found', 'This request is gone.');
        if (request.status !== 'requested') return fail('conflict', 'This request was already answered or withdrawn.');
        if (decision === 'decline') {
          request.status = 'declined';
          request.decidedAt = now().toISOString();
          return wait(undefined);
        }
        if (match.status !== 'recruiting') return fail('conflict', 'This game is full.');
        request.status = 'accepted';
        request.decidedAt = now().toISOString();
        addMatchEvent(match.id, request.playerId, 'joined');
        if (playersInOf(match) >= match.playersTotal) match.status = 'full';
        return wait(undefined);
      },
      // Player only: requested → withdrawn.
      withdrawRequest: async (requestId) => {
        requireMe();
        const request = db.joinRequests.find((r) => r.id === requestId);
        if (!request || request.playerId !== ME_AUTHOR_ID) return fail('not_found', 'This request is gone.');
        if (request.status !== 'requested') return fail('conflict', 'This request was already answered.');
        request.status = 'withdrawn';
        return wait(undefined);
      },
      // Organizer only: accepted → removed (final). Frees the spot (full → recruiting), and the player
      // leaves the group chat at once. Their bell links their DM with me.
      removePlayer: async (requestId) => {
        requireMe();
        const request = db.joinRequests.find((r) => r.id === requestId);
        const match = request && db.matches.find((m) => m.id === request.matchId);
        if (!request || !match || match.organizerId !== ME_AUTHOR_ID) return fail('not_found', 'This request is gone.');
        if (request.status !== 'accepted') return fail('conflict', "They're not in this game.");
        if (!isBeforeStart(match)) return fail('conflict', 'This game has already started.');
        request.status = 'removed';
        request.decidedAt = now().toISOString();
        if (match.status === 'full') match.status = 'recruiting';
        addMatchEvent(match.id, request.playerId, 'removed');
        tellPlayer('match_removed', match, ME_AUTHOR_ID, request.playerId);
        return wait(undefined);
      },
      // Before the start. A player: accepted → left (frees the spot; full → recruiting). The organizer:
      // the player accepted first becomes the organizer (accepted → promoted: one fewer player in, so
      // full → recruiting), or with nobody else the game is cancelled; either way every waiting
      // request is declined (declinedBecauseHostLeft). The guests the organizer brought stay counted.
      leave: async (matchId) => {
        requireMe();
        const match = findMatch(matchId);
        if (match.organizerId === ME_AUTHOR_ID) {
          if (!isBeforeStart(match)) return fail('conflict', "This game isn't running any more.");
          const at = now();
          for (const waiting of db.joinRequests) {
            if (waiting.matchId !== match.id || waiting.status !== 'requested') continue;
            waiting.status = 'declined';
            waiting.declinedBecauseHostLeft = true;
            waiting.decidedAt = at.toISOString();
            tellPlayer('match_declined', match, ME_AUTHOR_ID, waiting.playerId);
          }
          const [next] = acceptedPlayers(match.id);
          if (!next) {
            match.status = 'cancelled';
            return wait(undefined);
          }
          next.status = 'promoted';
          match.organizerId = next.playerId;
          if (match.status === 'full') match.status = 'recruiting';
          addMatchEvent(match.id, ME_AUTHOR_ID, 'left', at);
          // 1 ms later, so "left" always reads before "host".
          addMatchEvent(match.id, next.playerId, 'host', new Date(at.getTime() + 1));
          return wait(undefined);
        }
        const request = requestOf(match.id, ME_AUTHOR_ID);
        if (request?.status !== 'accepted') return fail('conflict', "You aren't in this game.");
        if (!isBeforeStart(match)) return fail('conflict', 'This game has already started.');
        request.status = 'left';
        if (match.status === 'full') match.status = 'recruiting';
        addMatchEvent(match.id, ME_AUTHOR_ID, 'left');
        return wait(undefined);
      },
      mine: async () => {
        requireMe();
        const mine = db.matches.filter((m) => isUpcoming(m) && isMatchMember(m, ME_AUTHOR_ID));
        return wait(mine.map(toMatch).sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
      },
      chats: async () => {
        requireMe();
        const cutoff = now().getTime() - MATCH_CHAT_LISTED_MS;
        const mine = db.matches
          .filter((m) => m.status !== 'cancelled' && isMatchMember(m, ME_AUTHOR_ID) && new Date(m.startsAt).getTime() > cutoff)
          .map(toMatchChat);
        return wait(mine.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      },
      chat: async (matchId) => {
        requireMe();
        return wait(toMatchChat(findChatMatch(matchId)));
      },
      chatMessages: async (matchId) => {
        requireMe();
        const match = findChatMatch(matchId);
        const lines = matchLinesOf(match.id);
        const newest = lines.at(-1);
        if (newest) db.matchChatReads[`${match.id}:${ME_AUTHOR_ID}`] = newest.sentAt; // reading moves my cursor to the newest
        return wait(lines.map(toMatchChatMessage));
      },
      sendChat: async (matchId, text) => {
        requireMe();
        const match = findChatMatch(matchId);
        if (!isUpcoming(match)) return fail('conflict', 'This game is over. The group chat is read-only now.');
        const parsed = sendMatchChatInput.safeParse({ text });
        if (!parsed.success) return fail('invalid', 'Write a message first.');
        const line: MatchChatRow = { id: id('mc'), matchId: match.id, authorId: ME_AUTHOR_ID, kind: 'text', text: parsed.data.text, sentAt: now().toISOString() };
        db.matchChat.push(line);
        db.matchChatReads[`${match.id}:${ME_AUTHOR_ID}`] = line.sentAt;
        return wait(toMatchChatMessage(line));
      },
    },

    lostFound: {
      list: () => wait(db.lost.map(toLost).filter((l) => isLostItemVisible(l, now()))),
      get: async (itemId) => {
        const item = toLost(findLost(itemId));
        if (!isLostItemVisible(item, now()) && !item.isMine && !item.conversationId) throw new ApiError('not_found', 'This post is gone.');
        return wait(item);
      },
      create: async ({ anonymous, checkQuestion, photoIds, ...input }) => {
        const me = requireMe();
        // All or nothing: a photo that isn't a ready, unused `lost` upload fails the whole post.
        const photoUrls = attachMedia(readyMedia(photoIds, 'lost'));
        const row: LostRow = {
          id: id('l'),
          ...input,
          photoUrls,
          ...(input.kind === 'found' && checkQuestion ? { checkQuestion } : {}),
          createdAt: now().toISOString(),
          authorId: ME_AUTHOR_ID,
          // Staff have no enrollment number to show.
          anonymous: anonymous || me.kind === 'staff',
          status: 'open',
        };
        db.lost.unshift(row);
        return wait(toLost(row));
      },
      resolve: async (itemId) => {
        requireMe();
        const row = findLost(itemId);
        if (row.authorId !== ME_AUTHOR_ID) throw new ApiError('forbidden', 'Only the poster can close this post.');
        if (toLost(row).status !== 'open') throw new ApiError('conflict', 'This post is closed.');
        row.status = 'resolved';
        row.resolvedAt = now().toISOString();
        return wait(toLost(row));
      },
      contact: async (itemId, answer) => {
        requireMe();
        const row = findLost(itemId);
        if (row.authorId === ME_AUTHOR_ID) throw new ApiError('forbidden', "You can't message yourself about your own post.");
        const existing = lostConversationOf(itemId, ME_AUTHOR_ID);
        if (existing) return wait({ conversationId: existing.id });
        if (toLost(row).status !== 'open') throw new ApiError('conflict', 'This post is closed.');
        const reply = answer?.trim();
        if (row.checkQuestion && !reply) throw new ApiError('invalid', 'Answer the check question first.');
        const convo = startConversation({ kind: 'lost', itemId }, row.authorId);
        if (reply) {
          db.dms.push({ id: id('d'), conversationId: convo.id, senderId: ME_AUTHOR_ID, text: row.checkQuestion ? `Check answer: ${reply}` : reply, sentAt: now().toISOString() });
        }
        return wait({ conversationId: convo.id });
      },
    },

    // Upload → ready in one step. The file is shown from an object URL; where there's none, it gets a
    // `/media/…` path like the backend's. An MP4 is a video (posts only), anything else a photo.
    media: {
      upload: async (file, purpose, onProgress) => {
        requireMe();
        const kind = file.type === 'video/mp4' ? 'video' : 'photo';
        const mediaId = crypto.randomUUID();
        const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : `/media/${mediaId}.${kind === 'video' ? 'mp4' : 'jpg'}`;
        if (kind === 'photo') {
          if (file.size > PHOTO_MAX_BYTES) throw new ApiError('invalid', 'That photo is too large. Try another one.');
          takeFromLimit(db.photoTimes, PHOTOS_PER_DAY, DAY_MS);
          db.media.set(mediaId, { kind, purpose, url, used: false });
          onProgress?.(1);
          return wait({ mediaId, kind, url, width: 1, height: 1 });
        }
        if (purpose !== 'post') throw new ApiError('invalid', 'Videos go with feed posts only.');
        if (file.size > VIDEO_MAX_BYTES) throw new ApiError('invalid', 'This video is too big. Try a shorter one.');
        takeFromLimit(db.videoTimes, VIDEOS_PER_DAY, DAY_MS);
        const durationSec = (await readVideoDuration(file)) ?? options.videoDurationSec ?? 15;
        if (durationSec > VIDEO_MAX_SEC) throw new ApiError('invalid', 'Videos can be up to 2 minutes.');
        db.media.set(mediaId, { kind, purpose, url, used: false, durationSec });
        onProgress?.(1);
        return wait({ mediaId, kind, url, width: 1, height: 1, durationSec });
      },
    },

    me: {
      updateVisibility: (patch) => {
        const me = requireMe();
        me.visibility = { ...me.visibility, ...patch };
        return wait(me);
      },
      notificationSettings: async () => {
        requireMe();
        return wait(db.notificationSettings);
      },
      updateNotificationSettings: async (patch) => {
        requireMe();
        db.notificationSettings = { ...db.notificationSettings, ...patch };
        return wait(db.notificationSettings);
      },
    },
    admin: createMockAdmin({
      now,
      // MOCK ONLY: any signed-in mock user is an admin, so /admin shows on localhost. Signed out → not_found, like the API.
      isAdmin: () => db.me !== null,
      adminName: () => db.me?.firstName ?? '',
      wait,
      notFound: () => fail('not_found', 'Not found.'),
    }),
  };
}

function sum(options: Array<{ votes: number }>): number {
  return options.reduce((acc, o) => acc + o.votes, 0);
}

/** A video's length from the browser's own `<video>` (the API reads it from the file). Undefined where it can't (jsdom). */
function readVideoDuration(file: Blob): Promise<number | undefined> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return Promise.resolve(undefined);
  const el = document.createElement('video');
  if (!el.canPlayType(file.type)) return Promise.resolve(undefined);
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const done = (value: number | undefined) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(undefined), 3000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined);
    el.onerror = () => done(undefined);
    el.src = url;
  });
}
