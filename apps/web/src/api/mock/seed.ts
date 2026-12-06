import type { JoinRequestStatus, Listing, LostItem, Match, MatchChatMessageKind, NotificationKind, Ride, RideChatMessageKind, FlairId, PostMedia } from '@circle/shared';
import { at, hoursAgo, minutesAgo } from './clock';
// Sample media for the preview (local files, mock only).
import academicBlock from './media/academic-block.svg';
import blueBottle from './media/blue-bottle.svg';
import campusWalk from './media/campus-walk.svg';
import earbudsCase from './media/earbuds-case.svg';
import middaySun from './media/midday-sun.svg';
import notesPage from './media/notes-page.svg';
import clipPoster from './media/sample-clip-poster.jpg';
import clip from './media/sample-clip.mp4';
import sportsComplex from './media/sports-complex.svg';

/**
 * Identity lives apart from content, mirroring the real backend (docs/PRODUCT.md → Privacy).
 * Content rows carry only an `authorId`; this table is the protected link.
 */
export interface Identity {
  authorId: string;
  email: string;
  enrollment: string;
  firstName: string;
  fullName: string;
  course: string;
  year: number;
}

export const ME_AUTHOR_ID = 'a_me';

export const IDENTITIES: Identity[] = [
  { authorId: ME_AUTHOR_ID, email: 'e23bbau0107@bennett.edu.in', enrollment: 'E23BBAU0107', firstName: 'Kabir', fullName: 'Kabir Malhotra', course: 'BBA (Hons)', year: 4 },
  { authorId: 'a_451', email: 'e22cseu0451@bennett.edu.in', enrollment: 'E22CSEU0451', firstName: 'Aarav', fullName: 'Aarav Sharma', course: 'CSE', year: 3 },
  { authorId: 'a_213', email: 'e21eceu0213@bennett.edu.in', enrollment: 'E21ECEU0213', firstName: 'Meera', fullName: 'Meera Iyer', course: 'BBA', year: 2 },
  { authorId: 'a_332', email: 'e24bbau0332@bennett.edu.in', enrollment: 'E24BBAU0332', firstName: 'Riya', fullName: 'Riya Kapoor', course: 'BBA', year: 1 },
  { authorId: 'a_118', email: 'e23mecu0118@bennett.edu.in', enrollment: 'E23MECU0118', firstName: 'Dev', fullName: 'Dev Arora', course: 'ME', year: 3 },
  { authorId: 'a_907', email: 'e25cseu0907@bennett.edu.in', enrollment: 'E25CSEU0907', firstName: 'Ishaan', fullName: 'Ishaan Verma', course: 'CSE', year: 1 },
];

/** Post state machine (docs/TECH.md → State machines): published → removed. Removed posts are gone for everyone. */
export type PostStatus = 'published' | 'removed';

export interface PostRow {
  id: string;
  authorId: string;
  status: PostStatus;
  anonymous: boolean;
  flair: FlairId;
  text: string;
  createdAt: string;
  imageLabel?: string;
  media?: PostMedia;
  poll?: { endsAt: string; options: Array<{ id: string; label: string; votes: number }>; myVote?: string };
  upvotes: number;
  upvotedByMe: boolean;
}

/** Reply state machine (docs/TECH.md → State machines): published → removed (left out of the thread; replies under it stay). */
export type ReplyStatus = 'published' | 'removed';

export interface ReplyRow {
  id: string;
  postId: string;
  /** The reply this answers; null when it answers the post. */
  replyToId: string | null;
  /** The first-level reply it sits under (flat, Instagram style); null for a first-level reply. */
  parentId: string | null;
  authorId: string;
  anonymous: boolean;
  status: ReplyStatus;
  text: string;
  createdAt: string;
  upvotes: number;
  upvotedByMe: boolean;
}

export function seedPosts(): PostRow[] {
  return [
    {
      id: 'p1', status: 'published', authorId: 'a_118', anonymous: true, flair: 'food', createdAt: minutesAgo(34), upvotes: 91, upvotedByMe: false,
      text: 'Best late-night food within walking distance? Settle this.',
      poll: {
        endsAt: new Date(Date.now() + 6 * 3_600_000).toISOString(), // open for 6 more hours
        options: [
          { id: 'o1', label: 'Kathi', votes: 143 },
          { id: 'o2', label: 'Night canteen', votes: 88 },
          { id: 'o3', label: 'Ordering in', votes: 61 },
          { id: 'o4', label: 'Honestly, sleep', votes: 20 },
        ],
      },
    },
    {
      id: 'p2', status: 'published', authorId: 'a_451', anonymous: false, flair: 'academics', createdAt: hoursAgo(1), upvotes: 126, upvotedByMe: false,
      text: 'Made a one-page summary of DBMS Unit 3, normalization up to BCNF with two solved PYQs. Reply if you want it.',
      media: { kind: 'photos', photos: [{ url: notesPage, alt: 'Handwritten DBMS notes on lined paper, with a highlighted line' }] },
    },
    {
      id: 'p3', status: 'published', authorId: ME_AUTHOR_ID, anonymous: true, flair: 'hostel', createdAt: hoursAgo(2), upvotes: 48, upvotedByMe: false,
      text: "Is anyone else's geyser in B-block cold since Monday? Raised a ticket twice already.",
      media: { kind: 'video', url: clip, posterUrl: clipPoster, durationSec: 6, alt: 'Short clip of cold blue water running from the tap' },
    },
    {
      id: 'p4', status: 'published', authorId: 'a_907', anonymous: true, flair: 'help', createdAt: hoursAgo(3), upvotes: 19, upvotedByMe: false,
      text: "Found a black earbuds case on the library stairs. Tell me the sticker on the back and it's yours.",
      imageLabel: 'Earbuds case, library stairs',
    },
    {
      id: 'p5', status: 'published', authorId: 'a_332', anonymous: true, flair: 'discussion', createdAt: hoursAgo(8), upvotes: 212, upvotedByMe: false,
      text: 'Shaded benches between the sports complex and the academic blocks, please.',
      media: {
        kind: 'photos',
        photos: [
          { url: campusWalk, alt: 'The walkway from the academic blocks, one bench and almost no shade' },
          { url: academicBlock, alt: 'Academic block entrance with an open forecourt' },
          { url: sportsComplex, alt: 'Sports complex track in full sun' },
          { url: middaySun, alt: 'Midday sun over the path with a single small tree' },
        ],
      },
    },
  ];
}

/**
 * p5's OP is Riya (a_332). r1b answers the OP's reply and r3b answers an anonymous reply, so both show "replying to".
 * p3 is mine (Kabir's): r5 and r5b (an answer to my r5a) are my two seeded notifications.
 */
export function seedReplies(): ReplyRow[] {
  const rows: ReplyRow[] = [];
  const r = (id: string, postId: string, replyToId: string | null, authorId: string, anonymous: boolean, mins: number, upvotes: number, text: string) => {
    const answered = rows.find((x) => x.id === replyToId);
    rows.push({
      id, postId, replyToId, parentId: answered ? answered.parentId ?? answered.id : null, authorId, anonymous, status: 'published',
      createdAt: minutesAgo(mins), upvotes, upvotedByMe: false, text,
    });
  };
  r('r1', 'p5', null, 'a_118', true, 120, 54, 'Yes please. Even a few trees would help, the walk back from labs is the worst.');
  r('r1a', 'p5', 'r1', 'a_332', true, 60, 22, 'Exactly. Putting this in the student council form too.');
  r('r1b', 'p5', 'r1a', 'a_118', true, 50, 7, 'Drop the form link here, I will fill it.');
  r('r2', 'p5', null, 'a_213', false, 60, 41, "There's a campus feedback form on the portal. If enough of us submit it, it comes up in the monthly meeting.");
  r('r3', 'p5', null, 'a_907', true, 40, 18, 'Add water coolers to that list.');
  r('r3a', 'p5', 'r3', 'a_118', true, 20, 6, 'The one near the courts is always empty.');
  r('r3b', 'p5', 'r3a', 'a_907', true, 10, 2, 'The library one works, at least.');
  r('r4', 'p5', null, 'a_451', true, 5, 3, 'Benches, shade and charging points. Dream setup.');
  r('r5', 'p3', null, 'a_213', true, 90, 12, 'Same in B-204. Warden said the plumber comes Thursday.');
  r('r5a', 'p3', 'r5', ME_AUTHOR_ID, true, 70, 3, 'Thursday it is, thanks.');
  r('r5b', 'p3', 'r5a', 'a_213', true, 30, 1, 'He came to B-210 today, so you should be next.');
  r('r6', 'p2', null, 'a_907', true, 50, 9, 'Yes please, the BCNF part always trips me up.');
  return rows;
}

/**
 * A ride as stored: the owner (the current host) is an author id; `members`, `isMine`, `myRequest`
 * etc. are projected per viewer. `createdAt` dates an empty group chat.
 */
export interface RideRow extends Pick<Ride, 'id' | 'direction' | 'destination' | 'departAt' | 'windowEnd' | 'seatsTotal' | 'note' | 'meetPoint' | 'status'> {
  ownerId: string;
  createdAt: string;
}

/**
 * A seat request: one per (ride, rider). Same statuses as a join request (`@circle/shared` → sports),
 * plus the rides-only `removed` (final) and `promoted` (became the host). See docs/TECH.md → Seat request.
 */
export interface SeatRequestRow {
  id: string;
  rideId: string;
  riderId: string;
  status: JoinRequestStatus;
  /** When the host answered it: the rider accepted first becomes the host if the host leaves. */
  decidedAt?: string;
  /** Declined automatically because the last seat was taken. */
  declinedBecauseFull?: boolean;
  /** Declined automatically because the host left the ride. */
  declinedBecauseHostLeft?: boolean;
}

/**
 * `seatsTotal` counts the owner. Aarav's airport ride has Meera in it; my (Kabir's) DLF ride has
 * Riya's request waiting (see seedSeatRequests + dm3); Ishaan's station ride is full with Dev.
 * My Noida ride has Aarav and Dev in it (a group chat going); I'm a rider in Meera's Cyber Hub ride.
 */
export function seedRides(): RideRow[] {
  return [
    {
      id: 'ride1', direction: 'leaving', destination: 'IGI Airport, T3', departAt: at(2, 5, 30), windowEnd: at(2, 6, 0),
      seatsTotal: 4, status: 'open', ownerId: 'a_451', createdAt: hoursAgo(30),
      note: 'Booking an Uber XL around 5:20. Small bags only.', meetPoint: 'Main gate, security cabin',
    },
    {
      id: 'ride2', direction: 'leaving', destination: 'Knowledge Park II Metro', departAt: at(1, 16, 45),
      seatsTotal: 3, status: 'open', ownerId: 'a_213', meetPoint: 'Gate 2', createdAt: hoursAgo(28),
    },
    {
      id: 'ride3', direction: 'leaving', destination: 'DLF Mall of India', departAt: at(3, 18, 0), windowEnd: at(3, 18, 30),
      seatsTotal: 4, status: 'open', ownerId: ME_AUTHOR_ID, meetPoint: 'Hostel circle', createdAt: hoursAgo(20),
    },
    {
      id: 'ride4', direction: 'leaving', destination: 'New Delhi Railway Stn', departAt: at(1, 21, 0),
      seatsTotal: 2, status: 'full', ownerId: 'a_907', meetPoint: 'Main gate', createdAt: hoursAgo(26),
    },
    {
      id: 'ride5', direction: 'leaving', destination: 'Noida Sector 18', departAt: at(4, 10, 0),
      seatsTotal: 4, status: 'open', ownerId: ME_AUTHOR_ID, meetPoint: 'Hostel circle', createdAt: hoursAgo(9),
      note: 'Shopping trip, back by evening.',
    },
    {
      id: 'ride6', direction: 'leaving', destination: 'Cyber Hub, Gurugram', departAt: at(5, 17, 30),
      seatsTotal: 3, status: 'open', ownerId: 'a_213', meetPoint: 'Gate 2', createdAt: hoursAgo(10),
    },
  ];
}

export function seedSeatRequests(): SeatRequestRow[] {
  return [
    { id: 'sr1', rideId: 'ride1', riderId: 'a_213', status: 'accepted', decidedAt: hoursAgo(22) },
    { id: 'sr2', rideId: 'ride3', riderId: 'a_332', status: 'requested' },
    { id: 'sr3', rideId: 'ride4', riderId: 'a_118', status: 'accepted', decidedAt: hoursAgo(24) },
    { id: 'sr4', rideId: 'ride5', riderId: 'a_451', status: 'accepted', decidedAt: hoursAgo(8) },
    { id: 'sr5', rideId: 'ride5', riderId: 'a_118', status: 'accepted', decidedAt: hoursAgo(5) },
    { id: 'sr6', rideId: 'ride6', riderId: ME_AUTHOR_ID, status: 'accepted', decidedAt: hoursAgo(7) },
  ];
}

/**
 * A line in a ride's group chat: a message, or an event about `authorId` (joined, left, was
 * removed, became the host). Author ids only; projected to first names.
 */
export interface RideChatRow {
  id: string;
  rideId: string;
  authorId: string;
  kind: RideChatMessageKind;
  text: string | null;
  sentAt: string;
}

/** My Noida ride (read up to date) and Meera's Cyber Hub ride (her last message unread). */
export function seedRideChat(): RideChatRow[] {
  const line = (id: string, rideId: string, authorId: string, kind: RideChatMessageKind, mins: number, text: string | null = null): RideChatRow =>
    ({ id, rideId, authorId, kind, text, sentAt: minutesAgo(mins) });
  return [
    line('rc1', 'ride5', 'a_451', 'joined', 8 * 60),
    line('rc2', 'ride5', 'a_451', 'text', 7 * 60, "Hey! I'll be at the hostel circle by 9:50."),
    line('rc3', 'ride5', 'a_118', 'joined', 5 * 60),
    line('rc4', 'ride5', 'a_118', 'text', 4 * 60, 'Can we stop at the metro on the way back?'),
    line('rc5', 'ride5', ME_AUTHOR_ID, 'text', 3 * 60, 'Sure, works for me.'),
    line('rc6', 'ride6', ME_AUTHOR_ID, 'joined', 7 * 60),
    line('rc7', 'ride6', 'a_213', 'text', 6 * 60, 'Welcome! Leaving from Gate 2.'),
    line('rc8', 'ride6', 'a_213', 'text', 50, 'Cab is booked, about 300 each.'),
  ];
}

/** Group chat read cursors: the newest line each member has seen, by `${rideId}:${authorId}`. */
export function seedRideChatReads(): Record<string, string> {
  return { [`ride5:${ME_AUTHOR_ID}`]: minutesAgo(3 * 60), [`ride6:${ME_AUTHOR_ID}`]: minutesAgo(6 * 60) };
}

export function seedListings(): Listing[] {
  const l = (id: string, category: Listing['category'], title: string, rupees: number, condition: Listing['condition'], seller: string, hrs: number, soldHrsAgo?: number): Listing => ({
    id, category, title, pricePaise: rupees * 100, condition, seller, createdAt: hoursAgo(hrs), photoLabels: [title], photoUrls: [], isMine: seller === 'E23BBAU0107',
    ...(soldHrsAgo === undefined ? { status: 'active' as const } : { status: 'sold' as const, soldAt: hoursAgo(soldHrsAgo) }),
  });
  return [
    l('s1', 'Electronics', 'Keychron K2 keyboard, brown switches', 3200, 'Like new', 'E22CSEU0451', 2),
    { ...l('s2', 'Books', 'DBMS + OS textbooks, set of two', 450, 'Good', 'E24BBAU0332', 5), photoUrls: [notesPage] },
    l('s3', 'Cycles', 'Hercules cycle with lock', 2800, 'Used', 'E23MECU0118', 24),
    l('s4', 'Electronics', 'Casio fx-991EX calculator', 900, 'Like new', 'E25CSEU0907', 26),
    l('s5', 'Hostel', 'Study lamp + extension board', 350, 'Good', 'E23BBAU0107', 48),
    l('s6', 'Hostel', 'Mini fridge, 50 L', 4500, 'Used', 'E21ECEU0213', 72, 24),
    // Sold 4 days ago: past the 3-day SOLD window, so it must never show in Buy & Sell.
    l('s7', 'Cycles', 'Firefox cycle, 21 gears', 5200, 'Good', 'E22CSEU0451', 150, 96),
  ];
}

/**
 * A DM: one-to-one, about one subject. One per (listing, buyer), (match, player) or (ride, rider, host).
 * `starterId` is the buyer / player / rider, `ownerId` the seller / organizer / ride owner. Author ids, never emails.
 */
export interface ConversationRow {
  id: string;
  subject:
    | { kind: 'listing'; listingId: string }
    | { kind: 'match'; matchId: string }
    | { kind: 'ride'; rideId: string }
    | { kind: 'lost'; itemId: string };
  starterId: string;
  ownerId: string;
  createdAt: string;
  /** Read cursor per participant: how many messages of this conversation they have seen. */
  readCount: Record<string, number>;
}

export interface DmRow {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  sentAt: string;
}

/**
 * Riya asked about my (Kabir's) study lamp; I've read her first message, not the second.
 * She also asked to join my Cricket match, and for a seat on my DLF ride; I haven't read those yet.
 */
export function seedConversations(): ConversationRow[] {
  return [
    { id: 'dm1', subject: { kind: 'listing', listingId: 's5' }, starterId: 'a_332', ownerId: ME_AUTHOR_ID, createdAt: minutesAgo(180), readCount: { a_332: 2, [ME_AUTHOR_ID]: 1 } },
    { id: 'dm2', subject: { kind: 'match', matchId: 'm3' }, starterId: 'a_332', ownerId: ME_AUTHOR_ID, createdAt: minutesAgo(40), readCount: { a_332: 1, [ME_AUTHOR_ID]: 0 } },
    { id: 'dm3', subject: { kind: 'ride', rideId: 'ride3' }, starterId: 'a_332', ownerId: ME_AUTHOR_ID, createdAt: minutesAgo(15), readCount: { a_332: 1, [ME_AUTHOR_ID]: 0 } },
    { id: 'dm4', subject: { kind: 'ride', rideId: 'ride6' }, starterId: ME_AUTHOR_ID, ownerId: 'a_213', createdAt: hoursAgo(9), readCount: { a_213: 1, [ME_AUTHOR_ID]: 1 } },
  ];
}

export function seedDms(): DmRow[] {
  return [
    { id: 'd1', conversationId: 'dm1', senderId: 'a_332', text: 'Hi! Is the study lamp still available?', sentAt: minutesAgo(180) },
    { id: 'd2', conversationId: 'dm1', senderId: 'a_332', text: 'Could I pick it up from B-block tonight?', sentAt: minutesAgo(25) },
    { id: 'd3', conversationId: 'dm2', senderId: 'a_332', text: 'Can I join? I bowl medium pace.', sentAt: minutesAgo(40) },
    { id: 'd4', conversationId: 'dm3', senderId: 'a_332', text: "Hi! Can I take a seat? I'll split the fare.", sentAt: minutesAgo(15) },
    { id: 'd5', conversationId: 'dm4', senderId: ME_AUTHOR_ID, text: 'Hi Meera, is there room for one more?', sentAt: hoursAgo(9) },
  ];
}

/**
 * A match as stored: the organizer is an author id; `organizer`, `members`, `isMine` etc. are
 * projected per viewer. `playersAlreadyIn` = the organizer plus the guests they bring (fixed when
 * the game is posted); `playersIn` = that plus accepted players, like the backend. `createdAt`
 * dates an empty group chat.
 */
export interface MatchRow extends Pick<Match, 'id' | 'sport' | 'startsAt' | 'playersTotal' | 'venue' | 'level' | 'status'> {
  organizerId: string;
  playersAlreadyIn: number;
  createdAt: string;
}

/**
 * A join request: one per (match, player). See `@circle/shared` → sports: requested → accepted /
 * declined / withdrawn; accepted → left / removed (final) / promoted (became the organizer).
 */
export interface JoinRequestRow {
  id: string;
  matchId: string;
  playerId: string;
  status: JoinRequestStatus;
  /** When the organizer answered it: the player accepted first becomes the organizer if the organizer leaves. */
  decidedAt?: string;
  /** Declined automatically because the organizer left the game. */
  declinedBecauseHostLeft?: boolean;
}

/**
 * Today at `hours`, or (late at night, once that's long gone) a couple of hours from now, so
 * the "today" match never drops out of the list while someone is clicking around.
 */
function laterToday(hours: number, now = new Date()): string {
  const iso = at(0, hours, 0, now);
  return new Date(iso).getTime() > now.getTime() ? iso : new Date(now.getTime() + 2 * 3_600_000).toISOString();
}

export function seedMatches(): MatchRow[] {
  return [
    { id: 'm1', sport: 'Badminton', startsAt: laterToday(19), playersTotal: 4, playersAlreadyIn: 3, venue: 'Indoor court 2', level: 'Intermediate', status: 'recruiting', organizerId: 'a_451', createdAt: hoursAgo(12) },
    { id: 'm2', sport: 'Football', startsAt: at(1, 18, 30), playersTotal: 10, playersAlreadyIn: 7, venue: 'Main ground', level: 'Any level', status: 'recruiting', organizerId: 'a_213', createdAt: hoursAgo(20) },
    // Mine (Kabir's): 3 friends with me, Dev is in (group chat going), and Riya asked to join (see dm2).
    { id: 'm3', sport: 'Cricket', startsAt: at(3, 16, 0), playersTotal: 8, playersAlreadyIn: 4, venue: 'Nets', level: 'Casual', status: 'recruiting', organizerId: ME_AUTHOR_ID, createdAt: hoursAgo(10) },
    // Full: sorts below every recruiting match.
    { id: 'm4', sport: 'Table tennis', startsAt: at(2, 17, 0), playersTotal: 2, playersAlreadyIn: 2, venue: 'Sports complex', level: 'Any level', status: 'full', organizerId: 'a_907', createdAt: hoursAgo(30) },
  ];
}

export function seedJoinRequests(): JoinRequestRow[] {
  return [
    { id: 'jr1', matchId: 'm3', playerId: 'a_332', status: 'requested' },
    { id: 'jr2', matchId: 'm3', playerId: 'a_118', status: 'accepted', decidedAt: hoursAgo(6) },
  ];
}

/**
 * A line in a game's group chat: a message, or an event about `authorId` (joined, left, was
 * removed, became the organizer). Author ids only; projected to first names.
 */
export interface MatchChatRow {
  id: string;
  matchId: string;
  authorId: string;
  kind: MatchChatMessageKind;
  text: string | null;
  sentAt: string;
}

/** My Cricket game: Dev joined and we sorted out the bat (read up to date). */
export function seedMatchChat(): MatchChatRow[] {
  const line = (id: string, matchId: string, authorId: string, kind: MatchChatMessageKind, mins: number, text: string | null = null): MatchChatRow =>
    ({ id, matchId, authorId, kind, text, sentAt: minutesAgo(mins) });
  return [
    line('mc1', 'm3', 'a_118', 'joined', 6 * 60),
    line('mc2', 'm3', 'a_118', 'text', 5 * 60, 'Thanks! Should I bring my bat?'),
    line('mc3', 'm3', ME_AUTHOR_ID, 'text', 2 * 60, 'Yes please, we have only one.'),
  ];
}

/** Game chat read cursors: the newest line each member has seen, by `${matchId}:${authorId}`. */
export function seedMatchChatReads(): Record<string, string> {
  return { [`m3:${ME_AUTHOR_ID}`]: minutesAgo(2 * 60) };
}

export interface LostRow extends Omit<LostItem, 'author' | 'isMine' | 'conversationId' | 'status'> {
  authorId: string;
  anonymous: boolean;
  status: 'open' | 'resolved';
}

export function seedLostItems(): LostRow[] {
  return [
    { id: 'l1', kind: 'found', what: 'Black earbuds case', where: 'Library stairs', when: hoursAgo(2), createdAt: hoursAgo(2), photoUrls: [earbudsCase], checkQuestion: 'What sticker is on the back?', authorId: 'a_907', anonymous: true, status: 'open' },
    { id: 'l2', kind: 'lost', what: 'Blue steel bottle', where: 'Block C', when: hoursAgo(26), createdAt: hoursAgo(25), photoUrls: [blueBottle], authorId: 'a_332', anonymous: true, status: 'open' },
    { id: 'l3', kind: 'found', what: 'Student ID, CSE 2026', where: 'Mess counter', when: hoursAgo(5), createdAt: hoursAgo(5), photoUrls: [], checkQuestion: 'What is the enrollment number?', authorId: 'a_213', anonymous: false, status: 'open' },
    { id: 'l4', kind: 'lost', what: 'Grey hoodie', where: 'Cricket nets', when: hoursAgo(50), createdAt: hoursAgo(48), photoUrls: [], authorId: 'a_118', anonymous: true, status: 'open' },
  ];
}

/**
 * A bell item as stored, like the backend's `notifications` table: who it's for and what it's about,
 * never who caused it. Lifecycle `unread → read`; deleted 7 days after `createdAt`.
 * About a post: title and body are projected from the post when the list is read (left out once
 * the post is removed). About anything else: `body` names MY subject (the ride, game or item).
 */
export interface NotificationRow {
  id: string;
  recipientId: string;
  kind: NotificationKind;
  subject: NotificationSubject;
  createdAt: string;
  read: boolean;
}
export type NotificationSubject =
  | { kind: 'post'; postId: string }
  | { kind: 'other'; body: string; href: string };

/**
 * One bell item of each kind that isn't a reply or a poll, all for me (Kabir). Riya's seat and
 * Cricket requests and her lamp message match the seeded DMs. The 8-day-old one is past the
 * 7-day window, so it never shows.
 */
export function seedNotificationSamples(): Array<Omit<NotificationRow, 'id' | 'recipientId' | 'read'> & { read?: boolean }> {
  const other = (body: string, href: string): NotificationSubject => ({ kind: 'other', body, href });
  return [
    { kind: 'ride_request', subject: other('DLF Mall of India', '/messages/dm3'), createdAt: minutesAgo(15) },
    { kind: 'dm_message', subject: other('Study lamp', '/messages/dm1'), createdAt: minutesAgo(25) },
    { kind: 'match_request', subject: other('Cricket', '/messages/dm2'), createdAt: minutesAgo(40) },
    { kind: 'reply_upvoted', subject: { kind: 'post', postId: 'p3' }, createdAt: minutesAgo(50), read: true },
    { kind: 'post_upvoted', subject: { kind: 'post', postId: 'p3' }, createdAt: minutesAgo(90), read: true },
    { kind: 'match_accepted', subject: other('Badminton', '/explore/sports'), createdAt: hoursAgo(5), read: true },
    { kind: 'ride_accepted', subject: other('IGI Airport, T3', '/rides/ride1'), createdAt: hoursAgo(20), read: true },
    { kind: 'lost_claim', subject: other('Blue steel bottle', '/lost/l2'), createdAt: hoursAgo(26), read: true },
    { kind: 'match_declined', subject: other('Football', '/explore/sports'), createdAt: hoursAgo(30), read: true },
    { kind: 'ride_declined', subject: other('Knowledge Park II Metro', '/rides/ride2'), createdAt: hoursAgo(50), read: true },
    { kind: 'ride_removed', subject: other('New Delhi Railway Stn', '/rides/ride4'), createdAt: hoursAgo(54), read: true },
    { kind: 'match_removed', subject: other('Table tennis', '/games/m4'), createdAt: hoursAgo(60), read: true },
    { kind: 'group_message', subject: other('Cyber Hub, Gurugram', '/rides/ride6/chat'), createdAt: hoursAgo(62), read: true },
    { kind: 'ride_new_host', subject: other('Noida Sector 18', '/rides/ride5/chat'), createdAt: hoursAgo(64), read: true },
    { kind: 'match_new_host', subject: other('Cricket', '/games/m3/chat'), createdAt: hoursAgo(66), read: true },
    { kind: 'dm_message', subject: other('Old message', '/messages/dm1'), createdAt: hoursAgo(8 * 24), read: true },
  ];
}
