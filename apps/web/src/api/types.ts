import type {
  ChatMessage, ConfirmDetailsInput, Conversation, CreateListingInput, CreateLostItemInput, CreateMatchInput, CreatePostInput,
  CreateReplyInput, CreateRideInput, DmMessage, Listing, LostItem, Match, Me, Notification, PendingDetails, Plan, Post,
  Reply, Ride, TopicId, Visibility,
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

export type FeedQuery = { topic: TopicId | 'all'; q?: string };
export type ReplySort = 'top' | 'newest';
export type PostAction = 'save' | 'show_less' | 'block' | 'report';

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
  feed: {
    list(query: FeedQuery): Promise<Post[]>;
    get(postId: string): Promise<Post>;
    create(input: CreatePostInput): Promise<Post>;
    toggleUpvote(postId: string): Promise<Post>;
    vote(postId: string, optionId: string): Promise<Post>;
    act(postId: string, action: PostAction): Promise<void>;
    replies(postId: string, sort: ReplySort): Promise<Reply[]>;
    reply(input: CreateReplyInput): Promise<Reply>;
    toggleReplyUpvote(postId: string, replyId: string): Promise<Reply>;
    reportReply(postId: string, replyId: string): Promise<void>;
  };
  notifications: {
    list(): Promise<Notification[]>;
    markAllRead(): Promise<void>;
  };
  rides: {
    list(): Promise<Ride[]>;
    get(rideId: string): Promise<Ride>;
    create(input: CreateRideInput): Promise<Ride>;
    /** Joins the ride and returns the plan whose chat opens right away. */
    join(rideId: string): Promise<{ ride: Ride; planId: string }>;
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
  /** Buy & Sell DMs: one-to-one, one conversation per (listing, buyer). Shown under Plans → Messages. */
  messages: {
    /** My conversations, most recently active first. */
    list(): Promise<Conversation[]>;
    get(conversationId: string): Promise<Conversation>;
    /** Oldest first. Reading marks the conversation read for me. */
    messages(conversationId: string): Promise<DmMessage[]>;
    send(conversationId: string, text: string): Promise<DmMessage>;
  };
  sports: {
    list(): Promise<Match[]>;
    create(input: CreateMatchInput): Promise<Match>;
    join(matchId: string): Promise<{ match: Match; planId: string }>;
  };
  lostFound: {
    list(): Promise<LostItem[]>;
    create(input: CreateLostItemInput): Promise<LostItem>;
  };
  plans: {
    list(): Promise<Plan[]>;
    get(planId: string): Promise<Plan>;
    messages(planId: string): Promise<ChatMessage[]>;
    send(planId: string, text: string): Promise<ChatMessage>;
    setMuted(planId: string, muted: boolean): Promise<Plan>;
    leave(planId: string): Promise<void>;
    /** Organizer only. */
    cancel(planId: string): Promise<void>;
  };
  me: {
    updateVisibility(patch: Partial<Visibility>): Promise<Me>;
    myPosts(): Promise<Post[]>;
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
