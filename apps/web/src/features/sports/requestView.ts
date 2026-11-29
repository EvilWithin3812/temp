import type { Conversation, DmSubject } from '@circle/shared';

export type MatchSubject = Extract<DmSubject, { kind: 'match' }>;

/** What the request banner in a match DM offers. `request` = "I'm in" from inside the DM. */
export type RequestAction = 'accept' | 'decline' | 'withdraw' | 'ask_again' | 'request';

export interface RequestBanner {
  tone: 'pending' | 'positive' | 'neutral';
  text: string;
  actions: RequestAction[];
}

/**
 * The banner a match DM shows, derived from the Join request state machine
 * (requested → accepted / declined / withdrawn; declined / withdrawn → requested) and the match's
 * status, from my side of the conversation. `null` = no banner.
 */
export function requestBanner(
  c: Pick<Conversation, 'role' | 'other'> & { subject: MatchSubject },
): RequestBanner | null {
  const { request, status } = c.subject;
  const name = c.other.name;
  const recruiting = status === 'recruiting';

  if (c.role === 'organizer') {
    switch (request?.status) {
      case undefined:
        return null;
      case 'requested':
        return recruiting
          ? { tone: 'pending', text: `${name} asked to join`, actions: ['accept', 'decline'] }
          : { tone: 'pending', text: `${name} asked to join · the match is full`, actions: ['decline'] };
      case 'accepted':
        return { tone: 'positive', text: `You accepted ${name}`, actions: [] };
      case 'declined':
        return { tone: 'neutral', text: `You declined ${name}`, actions: [] };
      case 'withdrawn':
        return { tone: 'neutral', text: `${name} withdrew their request`, actions: [] };
    }
  }

  switch (request?.status) {
    case undefined:
      return recruiting ? { tone: 'neutral', text: `Want to play? Ask ${name} for a spot.`, actions: ['request'] } : null;
    case 'requested':
      return { tone: 'pending', text: `Request sent · waiting for ${name}`, actions: ['withdraw'] };
    case 'accepted':
      return { tone: 'positive', text: "You're in", actions: [] };
    case 'declined':
      return { tone: 'neutral', text: `${name} couldn't take you this time`, actions: recruiting ? ['ask_again'] : [] };
    case 'withdrawn':
      return { tone: 'neutral', text: 'You withdrew your request', actions: recruiting ? ['ask_again'] : [] };
  }
}
