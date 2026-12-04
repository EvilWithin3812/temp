import type { Logger } from '../log';
import type { ChatService } from '../modules/chat';
import type { NotificationsService } from '../modules/notifications';
import type { RidesService } from '../modules/rides';
import type { SportsService } from '../modules/sports';

/**
 * The hourly chat clean-up (docs/TECH.md decision 45, State machines → Chat). Chats erase themselves
 * for both people once their subject is over: rides and games 24 h after they leave / start or are
 * cancelled, Buy & Sell and Lost & Found 3 days after they're sold / resolved or expire. Each module
 * decides what is due by its own rule; only chats go (and the bell items about them), never the ride,
 * game, listing or item. Safe to run again: a second run finds nothing.
 *
 * Run by the API Lambda on an EventBridge schedule (`{ job: 'chat-cleanup' }`, lambda.ts), and
 * locally with `npm run chats:cleanup`.
 */
export interface ChatCleanupDeps {
  chat: Pick<ChatService, 'conversationsDue' | 'eraseConversations'>;
  rides: Pick<RidesService, 'groupChatsDue' | 'eraseGroupChats'>;
  sports: Pick<SportsService, 'groupChatsDue' | 'eraseGroupChats'>;
  notifications: Pick<NotificationsService, 'forgetConversations' | 'forgetGroupChats'>;
  log: Logger;
}

export interface ChatCleanupResult {
  dms: number;
  rideChats: number;
  gameChats: number;
}

export async function runChatCleanup(deps: ChatCleanupDeps, at: Date): Promise<ChatCleanupResult> {
  const { chat, rides, sports, notifications, log } = deps;
  // Each step stands alone: one failing (e.g. a message written into a DM mid-erase) doesn't stop
  // the others, and whatever it left is found again by the next hourly run. Any failure is
  // rethrown at the end so the run still shows as failed.
  const failures: unknown[] = [];
  async function step<T>(name: string, work: () => Promise<T>, none: T): Promise<T> {
    try {
      return await work();
    } catch (err) {
      failures.push(err);
      log.error({ step: name, error: err instanceof Error ? err.name : 'unknown' }, 'chat clean-up step failed');
      return none;
    }
  }

  // DMs: their bell items first (they point at the conversation), then the DMs.
  const dms = await step(
    'dms',
    async () => {
      const due = await chat.conversationsDue(at);
      await notifications.forgetConversations(due);
      await chat.eraseConversations(due);
      return due.length;
    },
    0,
  );
  // Group chats: their bell items, then the lines and read cursors.
  const [rideChats, gameChats] = await step(
    'group chats',
    async () => {
      const [rideIds, gameIds] = await Promise.all([rides.groupChatsDue(at), sports.groupChatsDue(at)]);
      await notifications.forgetGroupChats(rideIds, gameIds);
      await Promise.all([rides.eraseGroupChats(rideIds), sports.eraseGroupChats(gameIds)]);
      return [rideIds.length, gameIds.length] as const;
    },
    [0, 0] as const,
  );
  const result = { dms, rideChats, gameChats };
  // Counts only: never an id or anything about a person.
  log.info(result, 'chat clean-up');
  if (failures.length > 0) throw failures[0];
  return result;
}
