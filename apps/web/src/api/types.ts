import type {
  AdminActivity, AdminOverview, AdminPeople, AdminPeopleQuery, AdminRange, AdminSystem, ConfirmDetailsInput, Conversation, CreateListingInput, CreateLostItemInput, CreateMatchInput, CreatePostInput,
  CreateReplyInput, CreateRideInput, ReplySort, DmMessage, FeedPage, FeedSort, Listing, LostItem, Match, MatchChat, MatchChatMessage, MediaPurpose, MediaReady, Me,
  Notification, NotificationSettings, PendingDetails, Post, Reply, Ride, RideChat, RideChatMessage, FlairId, VisibilityPatch,
} from '@circle/shared';

export type { ConfirmDetailsInput, PendingDetails } from '@circle/shared';

/** Result of the simulated Microsoft account picker (mock only). */
export type SignInResult =
  | { ok: true; details: PendingDetails }
  | { ok: false; reason: 'personal_account' };

/**
 * How "Continue with Microsoft" works. HTTP: a full-page redirect to the API, which sends the
 * browser back to `/` or `/sign-in` (`?error=…` on failure). Mock: an in-app simulated picker.
 */
export type MicrosoftSignIn =
  | { kind: 'redirect'; url: string }
  | { kind: 'simulated'; pick(account: string): Promise<SignInResult> };

export type FeedQuery = { sort: FeedSort; flair: FlairId | 'all'; q?: string };
export type { ReplySort } from '@circle/shared';

/**
 * The whole client ↔ server contract. Screens never call this directly: they use the hooks in
 * `features/*`. Two implementations: `mock/` (in-browser, VITE_USE_MOCKS) and `http.ts`.
 */
export interface CircleApi {
  auth: {
    /** The active account, or null (signed out, or details not confirmed yet). */
    getMe(): Promise<Me | null>;
    /** Signed in with Microsoft but "Check your details." not confirmed yet; otherwise null. */
    getPendingDetails(): Promise<PendingDetails | null>;
    microsoft: MicrosoftSignIn;
    confirmDetails(input: ConfirmDetailsInput): Promise<Me>;
    signOut(): Promise<void>;
    /** Ends every session of this account, on every device. */
    signOutEverywhere(): Promise<void>;
  };
  /**
   * The community feed: posts (backend `feed` module), polls (`polls`) and replies (`threads`).
   */
  feed: {
    /** One page (20) in Hot or New order. Pass the last page's `nextCursor` to get the next one. */
    list(query: FeedQuery, cursor?: string): Promise<FeedPage>;
    /** `not_found` once removed. */
    get(postId: string): Promise<Post>;
    /** Staff and faculty always post anonymously (the server enforces it). `rate_limited` past 5 an hour. */
    create(input: CreatePostInput): Promise<Post>;
    /** Upvote on or off (idempotent: setting the same value twice changes nothing). `rate_limited` past 300 an hour. */
    setUpvote(postId: string, upvoted: boolean): Promise<Post>;
    /** Save on or off for my Saved list (idempotent). */
    setSaved(postId: string, saved: boolean): Promise<Post>;
    /** Author only (`forbidden` otherwise): published → removed, gone for everyone. */
    remove(postId: string): Promise<void>;
    /** Posts I saved, most recently saved first (removed posts left out). */
    saved(): Promise<Post[]>;
    /** My own posts, newest first. Only I can see which anonymous posts are mine. */
    mine(): Promise<Post[]>;
    /** "New posts ↑": published posts newer than `since` (ISO), same flair filter as the feed. */
    newCount(query: Pick<FeedQuery, 'flair'>, since: string): Promise<number>;
    /** Polls: one vote, final (`conflict` if I already voted or the poll closed). Returns the post with results. */
    vote(postId: string, optionId: string): Promise<Post>;
    /** Replies (backend `threads` module). Top-level replies in `sort` order; children oldest first. */
    replies(postId: string, sort: ReplySort): Promise<Reply[]>;
    /** Staff and faculty always anonymous. `rate_limited` past 60 an hour. */
    reply(postId: string, input: CreateReplyInput): Promise<Reply>;
    /** Upvote on or off (idempotent). Shares the 300-an-hour upvote budget with posts. */
    setReplyUpvote(postId: string, replyId: string, upvoted: boolean): Promise<Reply>;
    /** Author only (`forbidden` otherwise): the reply disappears from the thread; replies under it stay. */
    removeReply(postId: string, replyId: string): Promise<void>;
  };
  /**
   * The Feed bell (backend `notifications` module): replies, upvotes, my polls ending, messages,
   * ride and match requests and decisions, Lost & Found replies. Items are deleted after 7 days.
   */
  notifications: {
    /** Newest first, at most 50. */
    list(): Promise<Notification[]>;
    /** unread → read for all of mine (the bell was opened). */
    markAllRead(): Promise<void>;
  };
  /**
   * Rides: a host posts a ride; others ask for a seat in a private DM with the host, who accepts
   * (takes a seat) or declines there. The last seat makes the ride full: waiting requests are
   * declined automatically and nobody new can contact the host.
   * Every ride also has a group chat (`RideChat`): the host and accepted riders, nobody else. A rider
   * joins it when accepted and loses it on leaving or being removed. If the host leaves, the rider
   * accepted first becomes the host; with nobody left, the ride is cancelled.
   */
  rides: {
    /** Upcoming rides, soonest first (full ones included, shown as full). */
    list(): Promise<Ride[]>;
    get(rideId: string): Promise<Ride>;
    create(input: CreateRideInput): Promise<Ride>;
    /**
     * "Ask for a seat": opens (or reuses) my DM with the current host and files a seat request.
     * `forbidden` on my own ride or once the host removed me; `conflict` unless the ride is open.
     * Already requested or accepted → just returns the DM.
     */
    requestSeat(rideId: string): Promise<{ conversationId: string }>;
    /** Host only: requested → accepted (takes a seat, joins the group chat; `conflict` if full) or → declined. */
    decideRequest(requestId: string, decision: 'accept' | 'decline'): Promise<void>;
    /** Rider only: requested → withdrawn. */
    withdrawRequest(requestId: string): Promise<void>;
    /**
     * Host only: accepted → removed (final: they can't ask again). Frees the seat (full → open).
     * `not_found` for anyone else; `conflict` unless accepted and the ride hasn't left.
     */
    removeRider(requestId: string): Promise<void>;
    /**
     * Leave before departure. A rider: accepted → left (frees the seat; full → open). The host: the
     * rider accepted first becomes the host (or, with nobody else in it, the ride is cancelled), and
     * waiting requests are declined (`declinedBecauseHostLeft`). `conflict` unless I'm in it and it
     * hasn't left; `not_found` if unknown.
     */
    leave(rideId: string): Promise<void>;
    /** Upcoming rides I host or was accepted into, soonest first. Shown in Plans. */
    mine(): Promise<Ride[]>;
    /** Group chats I'm in (upcoming rides, or ones that left in the last 7 days), latest activity first. */
    chats(): Promise<RideChat[]>;
    /** One group chat. `not_found` unless I'm in it (or the ride was cancelled). */
    chat(rideId: string): Promise<RideChat>;
    /** Messages and events, oldest first. Reading marks the chat read for me. */
    chatMessages(rideId: string): Promise<RideChatMessage[]>;
    /** `conflict` once the ride has left (`canSend` false). */
    sendChat(rideId: string, text: string): Promise<RideChatMessage>;
  };
  market: {
    /** Visible listings only: active, plus sold ones for 3 days after they sold (`isListingVisible`). */
    list(): Promise<Listing[]>;
    create(input: CreateListingInput): Promise<Listing>;
    /** Seller only: active → sold. Sets `soldAt`. `forbidden` if not mine, `conflict` if not active. */
    markSold(listingId: string): Promise<Listing>;
    /**
     * Opens (or reuses) the private DM between me and the seller about this listing.
     * `forbidden` on my own listing; `conflict` if it isn't active anymore (unless a DM already exists).
     */
    messageSeller(listingId: string): Promise<{ conversationId: string }>;
  };
  /** DMs about a listing (Buy & Sell), a match (Sports), a ride (Rides) or a Lost & Found post. One-to-one. Shown under Plans → Messages, with ride and game group chats (`rides.chats`, `sports.chats`). */
  messages: {
    /** My conversations, most recently active first. */
    list(): Promise<Conversation[]>;
    get(conversationId: string): Promise<Conversation>;
    /** Oldest first. Reading marks the conversation read for me. */
    messages(conversationId: string): Promise<DmMessage[]>;
    send(conversationId: string, text: string): Promise<DmMessage>;
    /** Delete a chat for me (the other person keeps it). `conflict` for a request still waiting for my answer. */
    hide(conversationId: string): Promise<void>;
    /** Undo `hide`. */
    restore(conversationId: string): Promise<void>;
  };
  /**
   * Sports: an organizer posts a match (a "game"); others ask to join in a private DM with the
   * organizer, who accepts (fills one spot) or declines there. Works like Rides (decision 34):
   * every game has a group chat (`MatchChat`) for the organizer and accepted players, nobody else.
   * A player joins it when accepted and loses it on leaving or being removed. If the organizer
   * leaves, the player accepted first becomes the organizer; with nobody left, the game is cancelled.
   */
  sports: {
    /** Upcoming matches, recruiting first, full ones last (`compareMatches`). */
    list(): Promise<Match[]>;
    /** One game (any status). `not_found` if unknown. */
    get(matchId: string): Promise<Match>;
    create(input: CreateMatchInput): Promise<Match>;
    /**
     * "I'm in": opens (or reuses) my DM with the current organizer and files a join request.
     * `forbidden` on my own match or once the organizer removed me; `conflict` if it isn't
     * recruiting (use `messageOrganizer`). Already requested or accepted → just returns the DM.
     */
    requestToJoin(matchId: string): Promise<{ conversationId: string }>;
    /** Opens (or reuses) my DM with the organizer without asking to join (e.g. the match is full). */
    messageOrganizer(matchId: string): Promise<{ conversationId: string }>;
    /** Organizer only: requested → accepted (fills a spot, joins the group chat; `conflict` if full) or → declined. */
    decideRequest(requestId: string, decision: 'accept' | 'decline'): Promise<void>;
    /** Player only: requested → withdrawn. */
    withdrawRequest(requestId: string): Promise<void>;
    /**
     * Organizer only: accepted → removed (final: they can't ask again). Frees the spot (full →
     * recruiting). `not_found` for anyone else; `conflict` unless accepted and the game hasn't started.
     */
    removePlayer(requestId: string): Promise<void>;
    /**
     * Leave before the start. A player: accepted → left (frees the spot; full → recruiting). The
     * organizer: the player accepted first becomes the organizer (or, with nobody else in it, the
     * game is cancelled), and waiting requests are declined (`declinedBecauseHostLeft`). The guests
     * the organizer brought stay counted. `conflict` unless I'm in it and it hasn't started.
     */
    leave(matchId: string): Promise<void>;
    /** Upcoming matches I organize or was accepted into, soonest first. Shown in Plans. */
    mine(): Promise<Match[]>;
    /** Group chats I'm in (upcoming games, or ones that started in the last 7 days), latest activity first. */
    chats(): Promise<MatchChat[]>;
    /** One group chat. `not_found` unless I'm in it (or the game was cancelled). */
    chat(matchId: string): Promise<MatchChat>;
    /** Messages and events, oldest first. Reading marks the chat read for me. */
    chatMessages(matchId: string): Promise<MatchChatMessage[]>;
    /** `conflict` once the game is over (`canSend` false). */
    sendChat(matchId: string, text: string): Promise<MatchChatMessage>;
  };
  /**
   * Lost & Found: anyone posts a lost or found item (anonymous or with their enrollment number;
   * staff always anonymous), with an optional photo. Others reply privately: "This is mine" /
   * "I found it" opens a DM with the poster. The poster closes it ("Got it back" / "Returned").
   */
  lostFound: {
    /** Open items (30 days), plus resolved ones for 3 days (`isLostItemVisible`). Newest first. */
    list(): Promise<LostItem[]>;
    get(itemId: string): Promise<LostItem>;
    /**
     * Posts the item. Its photo is uploaded first through `media` (purpose `lost`) and attached as
     * `photoIds`, all or nothing with the item.
     */
    create(input: CreateLostItemInput): Promise<LostItem>;
    /** Poster only: open → resolved. `forbidden` if not mine, `conflict` if not open. */
    resolve(itemId: string): Promise<LostItem>;
    /**
     * Opens (or reuses) my DM with the poster. `answer` is required (`invalid`) when the item has a
     * check question, and is sent as the first message. `forbidden` on my own post; `conflict` if
     * it isn't open (unless the DM already exists).
     */
    contact(itemId: string, answer?: string): Promise<{ conversationId: string }>;
  };
  /**
   * Photo and video uploads (backend `media` module, `@circle/shared` → media). Attach ready
   * photos as `photoIds` (posts, listings, Lost & Found), or a video and its cover photo as `video` (posts).
   */
  media: {
    /**
     * Uploads one file made on the phone: a JPEG from `lib/shrinkPhoto` (a photo), or an MP4 from
     * `lib/prepareVideo` (a video, `purpose` 'post' only; the kind follows the blob's type). Asks
     * for an upload link, sends the file there, then has the API check and clean it. `onProgress`
     * gets 0–1 while the file is sent. `invalid` if too big, `rate_limited` past the daily limit.
     */
    upload(file: Blob, purpose: MediaPurpose, onProgress?: (fraction: number) => void): Promise<MediaReady>;
  };
  /** The signed-in account's own settings (You). */
  me: {
    /** PUT /me/visibility: what plan members see. Returns the updated account. */
    updateVisibility(patch: VisibilityPatch): Promise<Me>;
    /** GET /me/notification-settings: which bell kinds are on (all on by default). */
    notificationSettings(): Promise<NotificationSettings>;
    /** PUT /me/notification-settings with any subset of the switches; returns all of them. A switched-off kind is never created. */
    updateNotificationSettings(patch: Partial<NotificationSettings>): Promise<NotificationSettings>;
  };
  /**
   * The private admin page (`/admin`, `@circle/shared` → stats). Read-only. For anyone who isn't an
   * admin (or isn't signed in) every call fails with `not_found`, exactly like an unknown address.
   */
  admin: {
    overview(range: AdminRange): Promise<AdminOverview>;
    /** One page of the accounts list (dates only, never times) plus the people counts. */
    people(query: AdminPeopleQuery): Promise<AdminPeople>;
    activity(range: AdminRange): Promise<AdminActivity>;
    /** AWS and database numbers (the server caches them 5 minutes). */
    system(): Promise<AdminSystem>;
  };
}

export type ApiErrorCode = 'not_found' | 'forbidden' | 'invalid' | 'unavailable' | 'conflict' | 'unauthorized' | 'rate_limited';

export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
