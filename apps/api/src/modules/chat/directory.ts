import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { ChatRepository } from './repository';
import type { SubjectKind, SubjectRef } from './types';
import type { StatsCounter } from '../stats';

/**
 * Chat's interface for the modules that own DM subjects (market, sports, rides).
 *
 * Where the "open a DM" logic sits:
 * - The subject's owning module decides **whether** a new DM may be opened (listing must be
 *   active, match upcoming, ride open, …) because it owns that subject's state machine. Its own routes
 *   (`POST /market/listings/:id/conversation`, `POST /sports/matches/:id/…`) call it.
 * - Chat owns the conversation itself: one per (subject, starter), get-or-create, never with
 *   yourself. That's enforced here, whatever the subject.
 * People are author ids, never account ids.
 */
export interface DmDirectory {
  /**
   * Get-or-create the starter's DM with the owner about `subject`. 403 if they're the same author.
   * `firstMessage` is sent from the starter only when the DM is new (e.g. a Lost & Found check answer).
   */
  openFor(args: {
    subject: SubjectRef;
    starterAuthorId: string;
    ownerAuthorId: string;
    firstMessage?: string;
  }): Promise<{ conversationId: string }>;
  /** The starter's existing DM about `subject`, if any. */
  findFor(subject: SubjectRef, starterAuthorId: string): Promise<string | null>;
  /** subject id → conversation id for every `kind` DM the author started (for list views). */
  idsStartedBy(starterAuthorId: string, kind: SubjectKind): Promise<Map<string, string>>;
}

/** `stats` counts the first message (`dm.message`), like any other DM message. */
export function createDmDirectory({ repo, stats, now }: { repo: ChatRepository; stats: StatsCounter; now: Clock }): DmDirectory {
  return {
    async openFor({ subject, starterAuthorId, ownerAuthorId, firstMessage }) {
      if (starterAuthorId === ownerAuthorId) throw new AppError('forbidden', "You can't message yourself");
      const createdAt = now();
      const c = await repo.getOrCreate({ subject, starterAuthorId, ownerAuthorId, createdAt });
      // Only a brand-new DM gets the first message (two tabs racing could both post it; harmless).
      if (firstMessage && c.lastMessageAt === null) {
        await repo.insertMessage({ conversationId: c.id, senderAuthorId: starterAuthorId, text: firstMessage, sentAt: createdAt });
        await stats.count('dm.message');
      }
      return { conversationId: c.id };
    },
    async findFor(subject, starterAuthorId) {
      return (await repo.findBySubjectAndStarter(subject, starterAuthorId))?.id ?? null;
    },
    idsStartedBy(starterAuthorId, kind) {
      return repo.idsByStarter(starterAuthorId, kind);
    },
  };
}
