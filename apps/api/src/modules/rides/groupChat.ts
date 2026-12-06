import type { RideChat, RideChatMessage } from '@circle/shared';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { NotificationSender } from '../notifications';
import { acceptedByRide, rideMembers } from './members';
import type { RidesRepository } from './repository';
import type { RideChatMessageRecord, RideRecord } from './types';
import { isUpcoming, RIDE_CHAT_HISTORY_MS } from './upcoming';

/**
 * A ride's group chat (docs/TECH.md → State machines → Ride group chat). Owned by the rides module;
 * one per ride, no rows of its own besides its lines and read cursors.
 *
 * - Members are derived, never stored: the ride's current owner (the host) and its `accepted`
 *   riders. Anyone else (a waiting, declined, left or removed rider, a former host, a stranger)
 *   gets 404, as for an unknown ride; a cancelled ride's chat is gone (404).
 * - Lines are added under the ride lock (`withLockedRide`): messages here, after re-checking
 *   membership; events (joined, left, removed, host) by the rides service in the same transaction
 *   as the seat request or ride change they record.
 * - `canSend` while the ride is upcoming (open, full or closed, until `RIDE_LIST_GRACE_MS` after
 *   departure); read-only after that (409 on send). Listed for `RIDE_CHAT_HISTORY_MS` after departure.
 * - Unread: lines by others after my read cursor (none yet: all of them); opening the messages
 *   moves the cursor to the newest line. A message rings every other member's bell, one item per
 *   chat ("3 new messages in a group chat"), never naming who wrote.
 * - Privacy: first names only (`from`, `members`), never an author id or enrollment number;
 *   `requestId` on members only for the host.
 */
export interface RideGroupChat {
  /** Group chats I'm in, for rides upcoming or departed within `RIDE_CHAT_HISTORY_MS`, latest activity first. */
  chats(viewer: Viewer): Promise<RideChat[]>;
  /** 404 unless I'm a member (and the ride isn't cancelled). */
  chat(viewer: Viewer, rideId: string): Promise<RideChat>;
  /** Oldest first; moves my read cursor to the newest line. 404 unless I'm a member. */
  chatMessages(viewer: Viewer, rideId: string): Promise<RideChatMessage[]>;
  /** 404 unless I'm a member; 409 once the chat is read-only (`canSend` false). */
  sendChat(viewer: Viewer, rideId: string, text: string): Promise<RideChatMessage>;
}

export interface RideGroupChatDeps {
  repo: RidesRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  /** The bell: a message rings every other member (collapsed per chat). */
  notifications: Pick<NotificationSender, 'groupMessage'>;
  now: Clock;
}

/** Shown when a profile is gone (`from` can't be empty). Never a name we don't have. */
const UNKNOWN_NAME = 'Someone';

const notFound = () => new AppError('not_found', 'Chat not found');

export function createRideGroupChat({ repo, accounts, notifications, now }: RideGroupChatDeps): RideGroupChat {
  /** The ride, if the viewer is in its chat. 404 otherwise (existence not revealed). */
  async function memberRide(viewer: Viewer, rideId: string): Promise<RideRecord> {
    const ride = await repo.findRide(rideId);
    if (!ride || ride.status === 'cancelled') throw notFound();
    if (ride.ownerAuthorId === viewer.authorId) return ride;
    const request = await repo.findRequestFor(rideId, viewer.authorId);
    if (request?.status !== 'accepted') throw notFound();
    return ride;
  }

  function toMessage(viewer: Viewer, m: RideChatMessageRecord, names: ReadonlyMap<string, { name: string }>): RideChatMessage {
    return {
      id: m.id,
      rideId: m.rideId,
      kind: m.kind,
      from: names.get(m.authorId)?.name ?? UNKNOWN_NAME,
      mine: m.authorId === viewer.authorId,
      text: m.text,
      sentAt: m.sentAt.toISOString(),
    };
  }

  async function toChats(viewer: Viewer, rides: readonly RideRecord[]): Promise<RideChat[]> {
    const ids = rides.map((r) => r.id);
    const [accepted, overviews] = await Promise.all([repo.listAccepted(ids), repo.chatOverviews(ids, viewer.authorId)]);
    const profiles = await accounts.getPublicProfiles([
      ...rides.map((r) => r.ownerAuthorId),
      ...accepted.map((q) => q.riderAuthorId),
      ...[...overviews.values()].flatMap((o) => (o.lastMessage ? [o.lastMessage.authorId] : [])),
    ]);
    const riders = acceptedByRide(accepted);
    const at = now();
    return rides.flatMap((r) => {
      const members = rideMembers(viewer.authorId, r.ownerAuthorId, riders.get(r.id) ?? [], profiles);
      if (!members) return []; // host unknown: like the Ride card, don't show it
      const overview = overviews.get(r.id);
      const last = overview?.lastMessage ?? null;
      return [
        {
          rideId: r.id,
          ride: {
            direction: r.direction,
            destination: r.destination,
            departAt: r.departAt.toISOString(),
            seatsTotal: r.seatsTotal,
            seatsTaken: 1 + r.acceptedCount,
            status: r.status,
          },
          members,
          amHost: r.ownerAuthorId === viewer.authorId,
          lastMessage: last ? toMessage(viewer, last, profiles) : null,
          unread: overview?.unread ?? 0,
          updatedAt: (last?.sentAt ?? r.createdAt).toISOString(),
          canSend: isUpcoming(r, at),
        },
      ];
    });
  }

  return {
    async chats(viewer) {
      const since = new Date(now().getTime() - RIDE_CHAT_HISTORY_MS);
      const chats = await toChats(viewer, await repo.listChatRidesFor(viewer.authorId, since));
      // Latest activity first; ISO strings sort like the times they name.
      return chats.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    },

    async chat(viewer, rideId) {
      const [chat] = await toChats(viewer, [await memberRide(viewer, rideId)]);
      if (!chat) throw notFound();
      return chat;
    },

    async chatMessages(viewer, rideId) {
      await memberRide(viewer, rideId);
      const lines = await repo.listChatMessages(rideId);
      const newest = lines[lines.length - 1];
      if (newest) await repo.advanceChatRead(rideId, viewer.authorId, newest.sentAt);
      const names = await accounts.getPublicProfiles(lines.map((m) => m.authorId));
      return lines.map((m) => toMessage(viewer, m, names));
    },

    async sendChat(viewer, rideId, text) {
      const body = text.trim();
      if (body.length === 0) throw new AppError('invalid', 'Message is empty');
      // Under the ride lock, so a rider removed (or a host who left) a moment ago can't post.
      const sent = await repo.withLockedRide(rideId, async (locked, tx) => {
        if (locked.status === 'cancelled') throw notFound();
        const members = [locked.ownerAuthorId, ...(await tx.listAccepted()).map((q) => q.riderAuthorId)];
        if (!members.includes(viewer.authorId)) throw notFound();
        const at = now();
        if (!isUpcoming(locked, at)) throw new AppError('conflict', 'This ride has left. The group chat is read-only now.');
        const message = await tx.insertChatMessage({ authorId: viewer.authorId, kind: 'text', text: body, sentAt: at });
        return { message, ride: locked, members };
      });
      if (!sent) throw notFound();
      // After the commit: the other members' bells (one item per chat, never who wrote).
      await notifications.groupMessage({
        group: { kind: 'ride', rideId, subject: { kind: 'ride', destination: sent.ride.destination, departAt: sent.ride.departAt } },
        memberAuthorIds: sent.members,
        senderAuthorId: viewer.authorId,
      });
      const names = await accounts.getPublicProfiles([viewer.authorId]);
      return toMessage(viewer, sent.message, names);
    },
  };
}
