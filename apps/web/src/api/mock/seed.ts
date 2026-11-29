import type { ChatMessage, Listing, LostItem, Match, Notification, Plan, PlanMember, Ride, TopicId } from '@circle/shared';
import { at, hoursAgo, minutesAgo } from './clock';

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

export interface PostRow {
  id: string;
  authorId: string;
  anonymous: boolean;
  topic: TopicId;
  text: string;
  createdAt: string;
  imageLabel?: string;
  poll?: { endsAt: string; options: Array<{ id: string; label: string; votes: number }>; myVote?: string };
  upvotes: number;
  upvotedByMe: boolean;
}

export interface ReplyRow {
  id: string;
  postId: string;
  parentId: string | null;
  authorId: string;
  anonymous: boolean;
  text: string;
  createdAt: string;
  upvotes: number;
  upvotedByMe: boolean;
}

export function seedPosts(): PostRow[] {
  return [
    {
      id: 'p1', authorId: 'a_118', anonymous: true, topic: 'food', createdAt: minutesAgo(34), upvotes: 91, upvotedByMe: false,
      text: 'Best late-night food within walking distance? Settle this.',
      poll: {
        endsAt: at(0, 23, 59),
        options: [
          { id: 'o1', label: 'Kathi', votes: 143 },
          { id: 'o2', label: 'Night canteen', votes: 88 },
          { id: 'o3', label: 'Ordering in', votes: 61 },
          { id: 'o4', label: 'Honestly, sleep', votes: 20 },
        ],
      },
    },
    {
      id: 'p2', authorId: 'a_451', anonymous: false, topic: 'academics', createdAt: hoursAgo(1), upvotes: 126, upvotedByMe: false,
      text: 'Made a one-page summary of DBMS Unit 3, normalization up to BCNF with two solved PYQs. Reply if you want it.',
    },
    {
      id: 'p3', authorId: ME_AUTHOR_ID, anonymous: true, topic: 'hostel', createdAt: hoursAgo(2), upvotes: 48, upvotedByMe: false,
      text: "Is anyone else's geyser in B-block cold since Monday? Raised a ticket twice already.",
    },
    {
      id: 'p4', authorId: 'a_907', anonymous: true, topic: 'lost', createdAt: hoursAgo(3), upvotes: 19, upvotedByMe: false,
      text: "Found a black earbuds case on the library stairs. Tell me the sticker on the back and it's yours.",
      imageLabel: 'Earbuds case, library stairs',
    },
    {
      id: 'p5', authorId: 'a_332', anonymous: true, topic: 'feedback', createdAt: hoursAgo(8), upvotes: 212, upvotedByMe: false,
      text: 'Shaded benches between the sports complex and the academic blocks, please.',
    },
  ];
}

export function seedReplies(): ReplyRow[] {
  const r = (id: string, postId: string, parentId: string | null, authorId: string, anonymous: boolean, mins: number, upvotes: number, text: string): ReplyRow =>
    ({ id, postId, parentId, authorId, anonymous, createdAt: minutesAgo(mins), upvotes, upvotedByMe: false, text });
  return [
    r('r1', 'p5', null, 'a_118', true, 120, 54, 'Yes please. Even a few trees would help, the walk back from labs is the worst.'),
    r('r1a', 'p5', 'r1', 'a_332', true, 60, 22, 'Exactly. Putting this in the student council form too.'),
    r('r2', 'p5', null, 'a_213', false, 60, 41, "There's a campus feedback form on the portal. If enough of us submit it, it comes up in the monthly meeting."),
    r('r3', 'p5', null, 'a_907', true, 40, 18, 'Add water coolers to that list.'),
    r('r3a', 'p5', 'r3', 'a_118', true, 20, 6, 'The one near the courts is always empty.'),
    r('r4', 'p5', null, 'a_451', true, 5, 3, 'Benches, shade and charging points. Dream setup.'),
    r('r5', 'p3', null, 'a_213', true, 90, 12, 'Same in B-204. Warden said the plumber comes Thursday.'),
    r('r6', 'p2', null, 'a_907', true, 50, 9, 'Yes please, the BCNF part always trips me up.'),
  ];
}

const member = (authorId: string, isOrganizer = false): PlanMember => {
  const who = IDENTITIES.find((i) => i.authorId === authorId)!;
  return { memberId: `m_${authorId}`, displayName: who.firstName, course: who.course, year: who.year, isOrganizer };
};

export function seedRides(): Ride[] {
  return [
    {
      id: 'ride1', direction: 'leaving', destination: 'IGI Airport, T3', departAt: at(6, 5, 30), windowEnd: at(6, 6, 0),
      seatsTotal: 4, members: [member('a_451', true), member('a_213')], status: 'open', joinedByMe: false,
      note: 'Booking an Uber XL around 5:20. Small bags only.', meetPoint: 'Main gate, security cabin',
    },
    {
      id: 'ride2', direction: 'leaving', destination: 'Knowledge Park II Metro', departAt: at(0, 16, 45),
      seatsTotal: 4, members: [member('a_332', true), member('a_118'), member('a_907')], status: 'open', joinedByMe: false, meetPoint: 'Gate 2',
    },
    {
      id: 'ride3', direction: 'leaving', destination: 'DLF Mall of India', departAt: at(0, 18, 0), windowEnd: at(0, 18, 30),
      seatsTotal: 4, members: [member('a_118', true)], status: 'open', joinedByMe: false, meetPoint: 'Hostel circle',
    },
    {
      id: 'ride4', direction: 'leaving', destination: 'New Delhi Railway Stn', departAt: at(5, 21, 0),
      seatsTotal: 3, members: [member('a_213', true), member('a_451'), member('a_332')], status: 'full', joinedByMe: false, meetPoint: 'Main gate',
    },
  ];
}

export function seedListings(): Listing[] {
  const l = (id: string, category: Listing['category'], title: string, rupees: number, condition: Listing['condition'], seller: string, hrs: number, soldHrsAgo?: number): Listing => ({
    id, category, title, pricePaise: rupees * 100, condition, seller, createdAt: hoursAgo(hrs), photoLabels: [title], isMine: seller === 'E23BBAU0107',
    ...(soldHrsAgo === undefined ? { status: 'active' as const } : { status: 'sold' as const, soldAt: hoursAgo(soldHrsAgo) }),
  });
  return [
    l('s1', 'Electronics', 'Keychron K2 keyboard, brown switches', 3200, 'Like new', 'E22CSEU0451', 2),
    l('s2', 'Books', 'DBMS + OS textbooks, set of two', 450, 'Good', 'E24BBAU0332', 5),
    l('s3', 'Cycles', 'Hercules cycle with lock', 2800, 'Used', 'E23MECU0118', 24),
    l('s4', 'Electronics', 'Casio fx-991EX calculator', 900, 'Like new', 'E25CSEU0907', 26),
    l('s5', 'Hostel', 'Study lamp + extension board', 350, 'Good', 'E23BBAU0107', 48),
    l('s6', 'Hostel', 'Mini fridge, 50 L', 4500, 'Used', 'E21ECEU0213', 72, 24),
    // Sold 4 days ago: past the 3-day SOLD window, so it must never show in Buy & Sell.
    l('s7', 'Cycles', 'Firefox cycle, 21 gears', 5200, 'Good', 'E22CSEU0451', 150, 96),
  ];
}

/** A Buy & Sell DM: one per (listing, buyer). Participants are author ids, never emails. */
export interface ConversationRow {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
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

/** Riya asked about my (Kabir's) study lamp; I've read her first message, not the second. */
export function seedConversations(): ConversationRow[] {
  return [{ id: 'dm1', listingId: 's5', buyerId: 'a_332', sellerId: ME_AUTHOR_ID, createdAt: minutesAgo(180), readCount: { a_332: 2, [ME_AUTHOR_ID]: 1 } }];
}

export function seedDms(): DmRow[] {
  return [
    { id: 'd1', conversationId: 'dm1', senderId: 'a_332', text: 'Hi! Is the study lamp still available?', sentAt: minutesAgo(180) },
    { id: 'd2', conversationId: 'dm1', senderId: 'a_332', text: 'Could I pick it up from B-block tonight?', sentAt: minutesAgo(25) },
  ];
}

export function seedMatches(): Match[] {
  return [
    { id: 'm1', sport: 'Badminton', startsAt: at(0, 19, 0), playersTotal: 4, members: [member('a_451', true), member('a_118'), member('a_907')], venue: 'Indoor court 2', level: 'Intermediate', status: 'recruiting', joinedByMe: false },
    { id: 'm2', sport: 'Football', startsAt: at(1, 6, 30), playersTotal: 10, members: [member('a_213', true), member('a_332'), member('a_118'), member('a_451'), member('a_907'), member('a_118'), member('a_451')].map((m, i) => ({ ...m, memberId: `${m.memberId}_${i}` })), venue: 'Main ground', level: 'Any level', status: 'recruiting', joinedByMe: false },
    { id: 'm3', sport: 'Cricket', startsAt: at(6, 16, 0), playersTotal: 8, members: [member('a_907', true), member('a_332'), member('a_213'), member('a_118')], venue: 'Nets', level: 'Casual', status: 'recruiting', joinedByMe: false },
  ];
}

export interface LostRow extends Omit<LostItem, 'author' | 'isMine'> {
  authorId: string;
  anonymous: boolean;
}

export function seedLostItems(): LostRow[] {
  return [
    { id: 'l1', kind: 'found', what: 'Black earbuds case', where: 'Library stairs', when: hoursAgo(2), checkQuestion: 'What sticker is on the back?', imageLabel: 'Black earbuds case', authorId: 'a_907', anonymous: true, status: 'open', replyCount: 3 },
    { id: 'l2', kind: 'lost', what: 'Blue steel bottle', where: 'Block C', when: hoursAgo(26), authorId: 'a_332', anonymous: true, status: 'open', replyCount: 0 },
    { id: 'l3', kind: 'found', what: 'Student ID, CSE 2026', where: 'Mess counter', when: hoursAgo(5), checkQuestion: 'What is the enrollment number?', authorId: 'a_213', anonymous: false, status: 'open', replyCount: 1 },
    { id: 'l4', kind: 'lost', what: 'Grey hoodie', where: 'Cricket nets', when: hoursAgo(50), authorId: 'a_118', anonymous: true, status: 'open', replyCount: 2 },
  ];
}

export function seedPlans(): Plan[] {
  return [
    { id: 'plan_m1', kind: 'match', refId: 'm1', title: 'Badminton doubles', subtitle: 'Indoor court 2 · 4 of 4, match on', startsAt: at(0, 19, 0), unread: 0, muted: false, isOrganizer: false, chat: 'active' },
    { id: 'plan_ride1', kind: 'ride', refId: 'ride1', title: 'IGI Airport ride', subtitle: 'Main gate · 2 of 4 seats', startsAt: at(6, 5, 30), unread: 2, muted: false, isOrganizer: false, chat: 'active' },
    { id: 'plan_m2', kind: 'match', refId: 'm2', title: '5-a-side football', subtitle: 'Main ground · 7 of 10', startsAt: at(8, 6, 30), unread: 0, muted: true, isOrganizer: false, chat: 'active' },
  ];
}

export function seedMessages(): ChatMessage[] {
  const m = (id: string, planId: string, from: string, mins: number, text: string): ChatMessage =>
    ({ id, planId, from, mine: false, text, sentAt: minutesAgo(mins) });
  return [
    m('c1', 'plan_ride1', 'Aarav', 300, 'Booking an Uber XL around 5:20. Main gate, by the security cabin.'),
    m('c2', 'plan_ride1', 'Meera', 280, 'Perfect, my flight is 9:40.'),
    m('c3', 'plan_ride1', 'Meera', 279, 'One cabin bag and a backpack okay?'),
    m('c4', 'plan_ride1', 'Aarav', 200, 'Yep, just no big suitcases.'),
    m('c5', 'plan_ride1', 'Aarav', 30, "Welcome! Around ₹850 total, we'll split after."),
    m('c6', 'plan_m1', 'Aarav', 90, 'Court 2 is booked from 7. Bring your own shuttles.'),
    m('c7', 'plan_m2', 'Meera', 600, 'Bibs are with me. See you at 6:30.'),
  ];
}

export function seedNotifications(): Notification[] {
  return [
    { id: 'n1', title: 'Metro ride now leaves 4:45 PM', body: 'Campus → KP II · Gate 2 unchanged', href: '/plans', read: false },
    { id: 'n2', title: 'Board games night was cancelled', body: 'The organizer called it off', href: '/plans', read: false },
    { id: 'n3', title: '4 replies on your post', body: 'You posted anonymously in Hostel life', href: '/post/p3', read: false },
  ];
}
