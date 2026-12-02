import type { RideMember } from '@circle/shared';
import type { SeatRequestRecord } from './types';

/**
 * Who's in a ride, as `viewerAuthorId` may see them: the host first, then accepted riders in the
 * order they were accepted. First names only (privacy), never an author id. Riders carry their
 * seat request id (for "Remove") only when the viewer is the host. Riders without a public profile
 * are left out; null when the host has none (don't show the ride).
 */
export function rideMembers(
  viewerAuthorId: string,
  ownerAuthorId: string,
  accepted: readonly SeatRequestRecord[],
  profiles: ReadonlyMap<string, { name: string }>,
): RideMember[] | null {
  const owner = profiles.get(ownerAuthorId);
  if (!owner) return null;
  const viewerIsHost = viewerAuthorId === ownerAuthorId;
  const members: RideMember[] = [{ name: owner.name, isOrganizer: true, isMe: viewerIsHost }];
  for (const q of accepted) {
    const rider = profiles.get(q.riderAuthorId);
    if (!rider) continue;
    const member: RideMember = { name: rider.name, isOrganizer: false, isMe: q.riderAuthorId === viewerAuthorId };
    if (viewerIsHost) member.requestId = q.id;
    members.push(member);
  }
  return members;
}

/** accepted requests grouped by ride id, keeping their order. */
export function acceptedByRide(accepted: readonly SeatRequestRecord[]): Map<string, SeatRequestRecord[]> {
  const byRide = new Map<string, SeatRequestRecord[]>();
  for (const q of accepted) byRide.set(q.rideId, [...(byRide.get(q.rideId) ?? []), q]);
  return byRide;
}
