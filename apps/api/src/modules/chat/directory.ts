import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import type { ChatRepository } from './repository';
import type { SubjectKind, SubjectRef } from './types';

/**
 * Chat's internal interface for the modules that own DM subjects (market, sports).
 *
 * Where the "open a DM" logic sits:
 * - The subject's owning module decides **whether** a new DM may be opened (listing must be
 *   active, match upcoming, …) because it owns that subject's state machine. Its own routes
 *   (`POST /market/listings/:id/conversation`, `POST /sports/matches/:id/…`) call it.
 * - Chat owns the conversation itself: one per (subject, starter), get-or-create, never with
 *   yourself. That's enforced here, whatever the subject.
 */
export interface DmDirectory {
  /** Get-or-create the starter's DM with the owner about `subject`. 403 if they're the same account. */
  openFor(args: { subject: SubjectRef; starterAccountId: string; ownerAccountId: string }): Promise<{ conversationId: string }>;
  /** The starter's existing DM about `subject`, if any. */
  findFor(subject: SubjectRef, starterAccountId: string): Promise<string | null>;
  /** subject id → conversation id for every `kind` DM the account started (for list views). */
  idsStartedBy(starterAccountId: string, kind: SubjectKind): Promise<Map<string, string>>;
}

export function createDmDirectory({ repo, now }: { repo: ChatRepository; now: Clock }): DmDirectory {
  return {
    async openFor({ subject, starterAccountId, ownerAccountId }) {
      if (starterAccountId === ownerAccountId) throw new AppError('forbidden', "You can't message yourself");
      const c = await repo.getOrCreate({ subject, starterAccountId, ownerAccountId, createdAt: now() });
      return { conversationId: c.id };
    },
    async findFor(subject, starterAccountId) {
      return (await repo.findBySubjectAndStarter(subject, starterAccountId))?.id ?? null;
    },
    idsStartedBy(starterAccountId, kind) {
      return repo.idsByStarter(starterAccountId, kind);
    },
  };
}
