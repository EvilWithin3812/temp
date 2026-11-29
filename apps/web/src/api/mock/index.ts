import {
  isListingVisible, sendDmInput, type ChatMessage, type Conversation, type DmMessage, type Listing, type LostItem, type Match,
  type Me, type Plan, type PlanMember, type Post, type PublicAuthor, type Reply, type Ride,
} from '@circle/shared';
import { ApiError, type CircleApi, type PendingDetails, type SignInResult } from '../types';
import {
  IDENTITIES, ME_AUTHOR_ID, seedConversations, seedDms, seedListings, seedLostItems, seedMatches, seedMessages,
  seedNotifications, seedPlans, seedPosts, seedReplies, seedRides,
  type ConversationRow, type DmRow, type LostRow, type PostRow, type ReplyRow,
} from './seed';

const UNIVERSITY_DOMAIN = '@bennett.edu.in';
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
}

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
    posts: seedPosts(),
    replies: seedReplies(),
    rides: seedRides(),
    listings: seedListings(),
    matches: seedMatches(),
    lost: seedLostItems(),
    plans: seedPlans(),
    messages: seedMessages(),
    notifications: seedNotifications(),
    conversations: seedConversations(),
    dms: seedDms(),
    hiddenPostIds: new Set<string>(),
    savedPostIds: new Set<string>(),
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
  const buildMe = (fullName: string, rideNameStyle: Me['rideNameStyle']): Me => ({
    firstName: fullName.split(/\s+/)[0] ?? fullName,
    fullName,
    enrollment: self.enrollment,
    course: self.course,
    year: self.year,
    maskedEmail: `${self.email[0]}••••••${UNIVERSITY_DOMAIN}`,
    rideNameStyle,
    visibility: { photo: true, course: true, year: true, interests: false },
    blockedCount: 2,
  });
  if (options.signedIn || readSession()) db.me = buildMe(self.fullName, 'first');

  const wait = <T,>(value: T): Promise<T> =>
    new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), latency));
  const fail = (code: ConstructorParameters<typeof ApiError>[0], msg: string): Promise<never> =>
    new Promise((_, reject) => setTimeout(() => reject(new ApiError(code, msg)), latency));
  const requireMe = (): Me => {
    if (!db.me) throw new ApiError('forbidden', 'Sign in first');
    return db.me;
  };
  const id = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
  const enrollmentOf = (authorId: string) => IDENTITIES.find((i) => i.authorId === authorId)!.enrollment;
  const meAsMember = (isOrganizer: boolean): PlanMember => {
    const me = requireMe();
    const name = me.rideNameStyle === 'first' ? me.firstName : `${me.firstName} ${me.fullName.split(/\s+/)[1]?.[0] ?? ''}.`;
    return { memberId: `m_${ME_AUTHOR_ID}`, displayName: name, course: me.visibility.course ? me.course : undefined, year: me.visibility.year ? me.year : undefined, isOrganizer };
  };

  // ---- projections (identity → what others may see) ----
  const toPost = (row: PostRow): Post => ({
    id: row.id,
    topic: row.topic,
    text: row.text,
    createdAt: row.createdAt,
    author: row.anonymous ? { kind: 'anonymous' } : { kind: 'enrollment', enrollment: enrollmentOf(row.authorId) },
    imageLabel: row.imageLabel,
    poll: row.poll
      ? row.poll.myVote
        ? { status: 'voted', options: row.poll.options, myOptionId: row.poll.myVote, totalVotes: sum(row.poll.options), endsAt: row.poll.endsAt }
        : { status: 'not_voted', options: row.poll.options.map(({ id: oid, label }) => ({ id: oid, label })), totalVotes: sum(row.poll.options), endsAt: row.poll.endsAt }
      : undefined,
    replyCount: db.replies.filter((r) => r.postId === row.id).length,
    upvotes: row.upvotes,
    upvotedByMe: row.upvotedByMe,
    isMine: row.authorId === ME_AUTHOR_ID,
  });

  /** Anon labels are assigned in order of first reply, per thread; they never carry over. */
  const toReplies = (postId: string): Reply[] => {
    const post = db.posts.find((p) => p.id === postId)!;
    const labels = new Map<string, number>();
    const chronological = db.replies.filter((r) => r.postId === postId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return chronological.map((r: ReplyRow) => {
      const isOp = r.authorId === post.authorId;
      let author: PublicAuthor;
      if (!r.anonymous) author = { kind: 'enrollment', enrollment: enrollmentOf(r.authorId) };
      else if (isOp) author = { kind: 'anonymous' };
      else {
        if (!labels.has(r.authorId)) labels.set(r.authorId, labels.size + 1);
        author = { kind: 'anon_label', label: labels.get(r.authorId)! };
      }
      return { id: r.id, parentId: r.parentId, text: r.text, createdAt: r.createdAt, author, isOp, upvotes: r.upvotes, upvotedByMe: r.upvotedByMe };
    });
  };

  const toLost = (row: LostRow): LostItem => {
    const { authorId, anonymous, ...rest } = row;
    return { ...rest, author: anonymous ? { kind: 'anonymous' } : { kind: 'enrollment', enrollment: enrollmentOf(authorId) }, isMine: authorId === ME_AUTHOR_ID };
  };

  const findPost = (postId: string) => {
    const row = db.posts.find((p) => p.id === postId);
    if (!row) throw new ApiError('not_found', 'This post was removed.');
    return row;
  };

  const ensurePlan = (kind: Plan['kind'], refId: string, title: string, subtitle: string, startsAt: string, isOrganizer: boolean): string => {
    const existing = db.plans.find((p) => p.refId === refId);
    if (existing) return existing.id;
    const plan: Plan = { id: `plan_${refId}`, kind, refId, title, subtitle, startsAt, unread: 0, muted: false, isOrganizer, chat: 'active' };
    db.plans.push(plan);
    return plan.id;
  };

  // ---- Buy & Sell DMs (same rules as the backend's market + chat modules) ----
  const authorIdOf = (enrollment: string) => IDENTITIES.find((i) => i.enrollment === enrollment)!.authorId;
  const dmsOf = (conversationId: string) => db.dms.filter((m) => m.conversationId === conversationId);
  /** Participants only; anyone else gets the same answer as a missing conversation. */
  const findConversation = (conversationId: string): ConversationRow => {
    const row = db.conversations.find((c) => c.id === conversationId);
    if (!row || (row.buyerId !== ME_AUTHOR_ID && row.sellerId !== ME_AUTHOR_ID)) throw new ApiError('not_found', 'This conversation is gone.');
    return row;
  };
  const toDm = (row: DmRow): DmMessage =>
    ({ id: row.id, conversationId: row.conversationId, mine: row.senderId === ME_AUTHOR_ID, text: row.text, sentAt: row.sentAt });
  const toConversation = (row: ConversationRow): Conversation => {
    const listing = db.listings.find((l) => l.id === row.listingId)!;
    const role = row.sellerId === ME_AUTHOR_ID ? 'seller' : 'buyer';
    // The other side is shown by display name and enrollment number. Never the email.
    const other = IDENTITIES.find((i) => i.authorId === (role === 'seller' ? row.buyerId : row.sellerId))!;
    const msgs = dmsOf(row.id);
    const last = msgs.at(-1);
    const unread = msgs.slice(row.readCount[ME_AUTHOR_ID] ?? 0).filter((m) => m.senderId !== ME_AUTHOR_ID).length;
    return {
      id: row.id,
      listing: { id: listing.id, title: listing.title, pricePaise: listing.pricePaise, status: listing.status },
      role,
      other: { name: other.firstName, enrollment: other.enrollment },
      lastMessage: last ? { text: last.text, sentAt: last.sentAt, mine: last.senderId === ME_AUTHOR_ID } : null,
      unread,
      updatedAt: last?.sentAt ?? row.createdAt,
    };
  };

  const signInOk = (fullName: string | null): SignInResult => {
    db.pending = { fullName, enrollment: self.enrollment, course: self.course, year: self.year };
    return { ok: true, details: db.pending };
  };

  return {
    auth: {
      getMe: () => wait(db.me),
      signInWithMicrosoft: (account) =>
        account.toLowerCase().endsWith(UNIVERSITY_DOMAIN) ? wait(signInOk(self.fullName)) : wait<SignInResult>({ ok: false, reason: 'personal_account' }),
      requestEmailCode: () => wait(undefined),
      verifyEmailCode: (_localPart, code) =>
        /^\d{6}$/.test(code) ? wait(signInOk(null)) : wait<SignInResult>({ ok: false, reason: 'wrong_code' }),
      confirmDetails: ({ fullName, rideNameStyle }) => {
        if (!db.pending) return fail('forbidden', 'Sign in first');
        db.me = buildMe(fullName.trim(), rideNameStyle);
        db.pending = null;
        writeSession(true);
        return wait(db.me);
      },
      signOut: () => {
        db.me = null;
        writeSession(false);
        return wait(undefined);
      },
    },

    feed: {
      list: ({ topic, q }) => {
        const needle = q?.trim().toLowerCase();
        const posts = db.posts
          .filter((p) => !db.hiddenPostIds.has(p.id))
          .filter((p) => topic === 'all' || p.topic === topic)
          .filter((p) => !needle || p.text.toLowerCase().includes(needle))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(toPost);
        return wait(posts);
      },
      get: (postId) => {
        const row = db.posts.find((p) => p.id === postId);
        return row ? wait(toPost(row)) : fail('not_found', 'This post was removed.');
      },
      create: (input) => {
        requireMe();
        const row: PostRow = {
          id: id('p'), authorId: ME_AUTHOR_ID, anonymous: input.anonymous, topic: input.topic, text: input.text.trim(),
          createdAt: new Date().toISOString(), imageLabel: input.imageLabel, upvotes: 0, upvotedByMe: false,
          poll: input.pollOptions
            ? { endsAt: new Date(Date.now() + 86_400_000).toISOString(), options: input.pollOptions.map((label, i) => ({ id: `o${i + 1}`, label, votes: 0 })) }
            : undefined,
        };
        db.posts.unshift(row);
        return wait(toPost(row));
      },
      toggleUpvote: (postId) => {
        const row = findPost(postId);
        row.upvotedByMe = !row.upvotedByMe;
        row.upvotes += row.upvotedByMe ? 1 : -1;
        return wait(toPost(row));
      },
      vote: (postId, optionId) => {
        const row = findPost(postId);
        if (!row.poll) return fail('invalid', 'Not a poll');
        if (row.poll.myVote) return fail('conflict', 'You already voted');
        const option = row.poll.options.find((o) => o.id === optionId);
        if (!option) return fail('invalid', 'Unknown option');
        option.votes += 1;
        row.poll.myVote = optionId;
        return wait(toPost(row));
      },
      act: (postId, action) => {
        findPost(postId);
        if (action === 'save') db.savedPostIds.add(postId);
        else db.hiddenPostIds.add(postId); // show less, block and report all remove it from your feed
        return wait(undefined);
      },
      replies: (postId, sort) => {
        findPost(postId);
        const list = toReplies(postId);
        if (sort === 'top') list.sort((a, b) => b.upvotes - a.upvotes);
        else list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return wait(list);
      },
      reply: (input) => {
        requireMe();
        findPost(input.postId);
        const row: ReplyRow = {
          id: id('r'), postId: input.postId, parentId: input.parentId, authorId: ME_AUTHOR_ID, anonymous: input.anonymous,
          text: input.text.trim(), createdAt: new Date().toISOString(), upvotes: 0, upvotedByMe: false,
        };
        // One level of nesting: replying to a child attaches to its top-level parent.
        if (row.parentId) {
          const parent = db.replies.find((r) => r.id === row.parentId);
          if (parent?.parentId) row.parentId = parent.parentId;
        }
        db.replies.push(row);
        return wait(toReplies(input.postId).find((r) => r.id === row.id)!);
      },
      toggleReplyUpvote: (postId, replyId) => {
        const row = db.replies.find((r) => r.id === replyId && r.postId === postId);
        if (!row) return fail('not_found', 'Reply not found');
        row.upvotedByMe = !row.upvotedByMe;
        row.upvotes += row.upvotedByMe ? 1 : -1;
        return wait(toReplies(postId).find((r) => r.id === replyId)!);
      },
      reportReply: () => wait(undefined),
    },

    notifications: {
      list: () => wait(db.notifications),
      markAllRead: () => {
        db.notifications.forEach((n) => (n.read = true));
        return wait(undefined);
      },
    },

    rides: {
      list: () => wait([...db.rides].filter((r) => r.status !== 'cancelled').sort((a, b) => a.departAt.localeCompare(b.departAt))),
      get: (rideId) => {
        const ride = db.rides.find((r) => r.id === rideId);
        return ride ? wait(ride) : fail('not_found', 'This ride is gone.');
      },
      create: (input) => {
        const ride: Ride = { id: id('ride'), ...input, members: [meAsMember(true)], status: 'open', joinedByMe: true };
        db.rides.push(ride);
        ensurePlan('ride', ride.id, `${ride.destination} ride`, `${ride.seatsTotal} seats`, ride.departAt, true);
        return wait(ride);
      },
      join: (rideId) => {
        const ride = db.rides.find((r) => r.id === rideId);
        if (!ride) return fail('not_found', 'This ride is gone.');
        if (!ride.joinedByMe) {
          if (ride.status !== 'open') return fail('conflict', 'This ride is full.');
          ride.members.push(meAsMember(false));
          ride.joinedByMe = true;
          if (ride.members.length >= ride.seatsTotal) ride.status = 'full';
        }
        const planId = ensurePlan('ride', ride.id, `${ride.destination} ride`, `${ride.members.length} of ${ride.seatsTotal} seats`, ride.departAt, false);
        return wait({ ride, planId });
      },
    },

    market: {
      list: () => {
        const at = now();
        return wait(db.listings.filter((l) => isListingVisible(l, at)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      },
      create: (input) => {
        const me = requireMe();
        // Buy & Sell is never anonymous: the seller is always the enrollment number.
        const listing: Listing = { id: id('s'), ...input, seller: me.enrollment, status: 'active', createdAt: now().toISOString(), isMine: true };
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
        const existing = db.conversations.find((c) => c.listingId === listingId && c.buyerId === ME_AUTHOR_ID);
        if (existing) return wait({ conversationId: existing.id });
        if (listing.status !== 'active') return fail('conflict', 'This item is no longer available.');
        const row: ConversationRow = {
          id: id('dm'), listingId, buyerId: ME_AUTHOR_ID, sellerId: authorIdOf(listing.seller), createdAt: now().toISOString(), readCount: {},
        };
        db.conversations.push(row);
        return wait({ conversationId: row.id });
      },
    },

    messages: {
      list: async () => {
        requireMe();
        const mine = db.conversations.filter((c) => c.buyerId === ME_AUTHOR_ID || c.sellerId === ME_AUTHOR_ID).map(toConversation);
        return wait(mine.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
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
        const parsed = sendDmInput.safeParse({ text });
        if (!parsed.success) return fail('invalid', 'Write a message first.');
        const msg: DmRow = { id: id('d'), conversationId: row.id, senderId: ME_AUTHOR_ID, text: parsed.data.text, sentAt: now().toISOString() };
        db.dms.push(msg);
        row.readCount[ME_AUTHOR_ID] = dmsOf(row.id).length;
        return wait(toDm(msg));
      },
    },

    sports: {
      list: () => wait([...db.matches].sort((a, b) => a.startsAt.localeCompare(b.startsAt))),
      create: (input) => {
        const others = Array.from({ length: input.playersAlreadyIn - 1 }, (_, i) => ({ memberId: id(`guest${i}`), displayName: 'Friend', isOrganizer: false }));
        const match: Match = {
          id: id('m'), sport: input.sport, startsAt: input.startsAt, playersTotal: input.playersTotal,
          members: [meAsMember(true), ...others], status: 'recruiting', joinedByMe: true,
        };
        db.matches.push(match);
        ensurePlan('match', match.id, match.sport, `${match.members.length} of ${match.playersTotal}`, match.startsAt, true);
        return wait(match);
      },
      join: (matchId) => {
        const match = db.matches.find((m) => m.id === matchId);
        if (!match) return fail('not_found', 'This match is gone.');
        if (!match.joinedByMe) {
          if (match.status !== 'recruiting') return fail('conflict', 'This match is full.');
          match.members.push(meAsMember(false));
          match.joinedByMe = true;
          if (match.members.length >= match.playersTotal) match.status = 'full';
        }
        const planId = ensurePlan('match', match.id, match.sport, `${match.members.length} of ${match.playersTotal}`, match.startsAt, false);
        return wait({ match, planId });
      },
    },

    lostFound: {
      list: () => wait(db.lost.filter((l) => l.status !== 'expired').map(toLost)),
      create: ({ anonymous, ...input }) => {
        requireMe();
        const row: LostRow = { id: id('l'), ...input, authorId: ME_AUTHOR_ID, anonymous, status: 'open', replyCount: 0 };
        db.lost.unshift(row);
        return wait(toLost(row));
      },
    },

    plans: {
      list: () => wait([...db.plans].sort((a, b) => a.startsAt.localeCompare(b.startsAt))),
      get: (planId) => {
        const plan = db.plans.find((p) => p.id === planId);
        return plan ? wait(plan) : fail('not_found', 'This plan is gone.');
      },
      messages: (planId) => {
        const plan = db.plans.find((p) => p.id === planId);
        if (plan) plan.unread = 0;
        return wait(db.messages.filter((m) => m.planId === planId));
      },
      send: (planId, text) => {
        const msg: ChatMessage = { id: id('c'), planId, from: 'You', mine: true, text: text.trim(), sentAt: new Date().toISOString() };
        db.messages.push(msg);
        return wait(msg);
      },
      setMuted: (planId, muted) => {
        const plan = db.plans.find((p) => p.id === planId);
        if (!plan) return fail('not_found', 'This plan is gone.');
        plan.muted = muted;
        return wait(plan);
      },
      leave: (planId) => {
        db.plans = db.plans.filter((p) => p.id !== planId);
        return wait(undefined);
      },
      cancel: (planId) => {
        const plan = db.plans.find((p) => p.id === planId);
        if (!plan) return fail('not_found', 'This plan is gone.');
        if (!plan.isOrganizer) return fail('forbidden', 'Only the organizer can cancel for everyone.');
        db.plans = db.plans.filter((p) => p.id !== planId);
        return wait(undefined);
      },
    },

    me: {
      updateVisibility: (patch) => {
        const me = requireMe();
        me.visibility = { ...me.visibility, ...patch };
        return wait(me);
      },
      myPosts: () => wait(db.posts.filter((p) => p.authorId === ME_AUTHOR_ID).map(toPost)),
    },
  };
}

function sum(options: Array<{ votes: number }>): number {
  return options.reduce((acc, o) => acc + o.votes, 0);
}
