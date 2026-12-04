import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { ChatRepository } from './repository';
import type { ConversationKey, SubjectKind } from './types';
import type { StatsCounter } from '../stats';

/** A DM the author started: what about, with whom (author id, never sent), and its id. */
export interface StartedDm {
  subjectId: string;
  ownerAuthorId: string;
  conversationId: string;
}

/**
 * Chat's interface for the modules that own DM subjects (market, sports, rides, lostfound).
 *
 * Where the "open a DM" logic sits:
 * - The subject's owning module decides **whether** a new DM may be opened (listing must be
 *   active, match upcoming, ride open, …) because it owns that subject's state machine. Its own routes
 *   (`POST /market/listings/:id/conversation`, `POST /sports/matches/:id/…`) call it.
 * - Chat owns the conversation itself: one per (subject, starter, owner), get-or-create, never with
 *   yourself. That's enforced here, whatever the subject. Listing and Lost & Found owners never
 *   change, so for them that is one per (subject, starter); a ride's host and a match's organizer
 *   can change, and the DM with the new one is a new conversation (the old one stays, read-only).
 * People are author ids, never account ids.
 */
export interface DmDirectory {
  /**
   * Get-or-create the starter's DM with the owner about `subject`. 403 if they're the same author.
   * `firstMessage` is sent from the starter only when the DM is new (e.g. a Lost & Found check answer).
   * `awaitsOwner`: the starter just asked something the owner must answer (a seat or join request),
   * so if the owner had deleted this DM it comes back to their list (decision 44: nobody is
   * silently ignored).
   */
  openFor(args: ConversationKey & { firstMessage?: string; awaitsOwner?: boolean }): Promise<{ conversationId: string }>;
  /** The starter's existing DM with the owner about `subject`, if any. */
  findFor(key: ConversationKey): Promise<string | null>;
  /**
   * subject id → conversation id for every `kind` DM the author started (for list views). For
   * subjects whose owner never changes (listing, lost); rides and matches use `startedBy`.
   */
  idsStartedBy(starterAuthorId: string, kind: SubjectKind): Promise<Map<string, string>>;
  /** Every `kind` DM the author started, with its owner, oldest first. */
  startedBy(starterAuthorId: string, kind: SubjectKind): Promise<StartedDm[]>;
}

/** `stats` counts the first message (`dm.message`), like any other DM message. */
export function createDmDirectory({ repo, stats, now }: { repo: ChatRepository; stats: StatsCounter; now: Clock }): DmDirectory {
  const startedBy: DmDirectory['startedBy'] = async (starterAuthorId, kind) =>
    (await repo.listByStarter(starterAuthorId, kind)).map((c) => ({
      subjectId: c.subject.id,
      ownerAuthorId: c.ownerAuthorId,
      conversationId: c.id,
    }));

  return {
    async openFor({ subject, starterAuthorId, ownerAuthorId, firstMessage, awaitsOwner }) {
      if (starterAuthorId === ownerAuthorId) throw new AppError('forbidden', "You can't message yourself");
      const createdAt = now();
      const c = await repo.getOrCreate({ subject, starterAuthorId, ownerAuthorId, createdAt });
      // Only a brand-new DM gets the first message (two tabs racing could both post it; harmless).
      if (firstMessage && c.lastMessageAt === null) {
        await repo.insertMessage({ conversationId: c.id, senderAuthorId: starterAuthorId, text: firstMessage, sentAt: createdAt });
        await stats.count('dm.message');
      }
      if (awaitsOwner) await repo.unhide(c.id, ownerAuthorId);
      return { conversationId: c.id };
    },
    async findFor(key) {
      return (await repo.findByKey(key))?.id ?? null;
    },
    async idsStartedBy(starterAuthorId, kind) {
      return new Map((await startedBy(starterAuthorId, kind)).map((d) => [d.subjectId, d.conversationId]));
    },
    startedBy,
  };
}
