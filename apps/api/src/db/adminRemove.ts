import { z } from 'zod';
import { AppError } from '../http/errors';
import type { FeedService } from '../modules/feed';
import type { ThreadsService } from '../modules/threads';

/**
 * Admin remove (docs/PRODUCT.md → Community feed → Harmful posts; build step 7): Ansh or Nitesh
 * remove a post or a reply without ever seeing who wrote it. Goes through the feed and threads
 * services (published → removed); prints only the id and the outcome.
 */
export type AdminRemoveCommand = { target: 'post'; postId: string } | { target: 'reply'; postId: string; replyId: string };

export const ADMIN_REMOVE_USAGE = 'Usage: npm run admin:remove -- post <postId> | reply <postId> <replyId>';

const id = z.uuid();

/** Parses `post <postId>` or `reply <postId> <replyId>` (ids are uuids); null for anything else. */
export function parseAdminRemoveArgs(args: readonly string[]): AdminRemoveCommand | null {
  const [target, ...ids] = args;
  if (!ids.every((v) => id.safeParse(v).success)) return null;
  if (target === 'post' && ids.length === 1) return { target, postId: ids[0]! };
  if (target === 'reply' && ids.length === 2) return { target, postId: ids[0]!, replyId: ids[1]! };
  return null;
}

/** Runs the command; the line to print. Unknown or already removed ids are reported, not thrown. */
export async function runAdminRemove(
  services: { feed: Pick<FeedService, 'adminRemove'>; threads: Pick<ThreadsService, 'adminRemove'> },
  cmd: AdminRemoveCommand,
): Promise<{ ok: boolean; message: string }> {
  try {
    if (cmd.target === 'post') {
      await services.feed.adminRemove(cmd.postId);
      return { ok: true, message: `Removed post ${cmd.postId}.` };
    }
    await services.threads.adminRemove(cmd.postId, cmd.replyId);
    return { ok: true, message: `Removed reply ${cmd.replyId}.` };
  } catch (err) {
    if (!(err instanceof AppError) || (err.code !== 'not_found' && err.code !== 'conflict')) throw err;
    const what = cmd.target === 'post' ? `post ${cmd.postId}` : `reply ${cmd.replyId} in post ${cmd.postId}`;
    return { ok: false, message: err.code === 'not_found' ? `No ${what}.` : `The ${what} is already removed.` };
  }
}
