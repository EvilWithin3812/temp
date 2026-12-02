import type { Conversation, DmSubject } from '@circle/shared';
import { canLeaveMatch } from '../explore/matchView';
import { canLeaveRide } from '../explore/rideView';

export type MatchSubject = Extract<DmSubject, { kind: 'match' }>;
export type RideSubject = Extract<DmSubject, { kind: 'ride' }>;
/** A DM subject that carries a join request: a match spot or a ride seat. */
export type RequestSubject = MatchSubject | RideSubject;

/**
 * What the request banner in a match or ride DM offers. `request` = "I'm in" / "Ask for a seat"
 * from inside the DM. `leave` = an accepted player / rider leaves an upcoming game / ride (asks to
 * confirm first). `ask_new_host` = the organizer / host left while I was waiting: ask the new one
 * (opens a new DM with them).
 */
export type RequestAction = 'accept' | 'decline' | 'withdraw' | 'ask_again' | 'ask_new_host' | 'request' | 'leave';

export interface RequestBanner {
  tone: 'pending' | 'positive' | 'neutral';
  text: string;
  actions: RequestAction[];
}

/** Whether the subject still takes requests: a recruiting match or an open ride. */
export const takesRequests = (subject: RequestSubject) =>
  subject.kind === 'match' ? subject.status === 'recruiting' : subject.status === 'open';

/** Words that differ between a match (spot) and a ride (seat). */
const WORDS = {
  match: {
    asked: 'asked to join', full: 'the match is full', invite: (name: string) => `Want to play? Ask ${name} for a spot.`,
    thing: 'game', leader: 'organizer', hostLeft: 'The organizer left. Ask again to join with the new organizer.',
  },
  ride: {
    asked: 'asked for a seat', full: 'the ride is full', invite: (name: string) => `Want a seat? Ask ${name}.`,
    thing: 'ride', leader: 'host', hostLeft: 'The host left this ride. Ask the new host for a seat.',
  },
} as const;

/**
 * The banner a match or ride DM shows, derived from the Join / Seat request state machine
 * (requested → accepted / declined / withdrawn; accepted → left / removed / promoted;
 * declined / withdrawn / left / promoted → requested; removed is final) and the subject's status,
 * from my side of the conversation. `null` = no banner.
 * `now` decides whether a ride has departed or a game has started (no leaving after that).
 */
export function requestBanner(
  c: Pick<Conversation, 'role' | 'other'> & { subject: RequestSubject },
  now: Date = new Date(),
): RequestBanner | null {
  const { request } = c.subject;
  const name = c.other.name;
  const open = takesRequests(c.subject);
  const words = WORDS[c.subject.kind];
  const filledUp = c.subject.kind === 'ride' && request?.declinedBecauseFull === true;
  const hostLeft = request?.declinedBecauseHostLeft === true;

  if (c.role === 'organizer') {
    switch (request?.status) {
      case undefined:
        return null;
      case 'requested':
        return open
          ? { tone: 'pending', text: `${name} ${words.asked}`, actions: ['accept', 'decline'] }
          : { tone: 'pending', text: `${name} ${words.asked} · ${words.full}`, actions: ['decline'] };
      case 'accepted':
        return { tone: 'positive', text: `You accepted ${name}`, actions: [] };
      case 'declined':
        if (hostLeft) return { tone: 'neutral', text: `You left the ${words.thing} before answering ${name}`, actions: [] };
        return { tone: 'neutral', text: filledUp ? `The ride filled up before you answered ${name}` : `You declined ${name}`, actions: [] };
      case 'withdrawn':
        return { tone: 'neutral', text: `${name} withdrew their request`, actions: [] };
      case 'left':
        return { tone: 'neutral', text: `${name} left the ${words.thing}`, actions: [] };
      case 'removed':
        return { tone: 'neutral', text: `You removed ${name} from the ${words.thing}`, actions: [] };
      case 'promoted':
        return { tone: 'neutral', text: `${name} is now the ${words.leader}`, actions: [] };
    }
  }

  const again: RequestAction[] = open ? ['ask_again'] : [];
  switch (request?.status) {
    case undefined:
      return open ? { tone: 'neutral', text: words.invite(name), actions: ['request'] } : null;
    case 'requested':
      return { tone: 'pending', text: `Request sent · waiting for ${name}`, actions: ['withdraw'] };
    case 'accepted': {
      const s = c.subject;
      const leavable = s.kind === 'ride'
        ? canLeaveRide({ status: s.status, departAt: s.departAt, inRide: true }, now)
        : canLeaveMatch({ status: s.status, startsAt: s.startsAt, inGame: true }, now);
      return { tone: 'positive', text: "You're in", actions: leavable ? ['leave'] : [] };
    }
    case 'declined':
      if (hostLeft) {
        return { tone: 'neutral', text: words.hostLeft, actions: open ? ['ask_new_host'] : [] };
      }
      return filledUp
        ? { tone: 'neutral', text: `This ride filled up before ${name} could reply.`, actions: again }
        : { tone: 'neutral', text: `${name} couldn't take you this time`, actions: again };
    case 'withdrawn':
      return { tone: 'neutral', text: 'You withdrew your request', actions: again };
    case 'left':
      return { tone: 'neutral', text: `You left this ${words.thing}`, actions: again };
    case 'removed':
      return { tone: 'neutral', text: `The ${words.leader} removed you from this ${words.thing}`, actions: [] };
    case 'promoted':
      return { tone: 'positive', text: `You're the ${words.leader} of this ${words.thing} now`, actions: [] };
  }
}
