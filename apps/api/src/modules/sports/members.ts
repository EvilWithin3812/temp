import type { MatchMember } from '@circle/shared';
import type { RequestRecord } from './types';

/**
 * Who's in a game on the app, as `viewerAuthorId` may see them: the organizer first, then accepted
 * players in the order they were accepted. First names only (privacy), never an author id. Players
 * carry their join request id (for "Remove") only when the viewer is the organizer. Players without
 * a public profile are left out; null when the organizer has none (don't show the game).
 */
export function matchMembers(
  viewerAuthorId: string,
  organizerAuthorId: string,
  accepted: readonly RequestRecord[],
  profiles: ReadonlyMap<string, { name: string }>,
): MatchMember[] | null {
  const organizer = profiles.get(organizerAuthorId);
  if (!organizer) return null;
  const viewerIsOrganizer = viewerAuthorId === organizerAuthorId;
  const members: MatchMember[] = [{ name: organizer.name, isOrganizer: true, isMe: viewerIsOrganizer }];
  for (const q of accepted) {
    const player = profiles.get(q.playerAuthorId);
    if (!player) continue;
    const member: MatchMember = { name: player.name, isOrganizer: false, isMe: q.playerAuthorId === viewerAuthorId };
    if (viewerIsOrganizer) member.requestId = q.id;
    members.push(member);
  }
  return members;
}

/** accepted requests grouped by match id, keeping their order. */
export function acceptedByMatch(accepted: readonly RequestRecord[]): Map<string, RequestRecord[]> {
  const byMatch = new Map<string, RequestRecord[]>();
  for (const q of accepted) byMatch.set(q.matchId, [...(byMatch.get(q.matchId) ?? []), q]);
  return byMatch;
}
