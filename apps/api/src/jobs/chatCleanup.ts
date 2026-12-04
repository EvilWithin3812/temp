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
  // DMs: their bell items first (they point at the conversation), then the DMs.
  const dms = await chat.conversationsDue(at);
  await notifications.forgetConversations(dms);
  await chat.eraseConversations(dms);
  // Group chats: their bell items, then the lines and read cursors.
  const [rideChats, gameChats] = await Promise.all([rides.groupChatsDue(at), sports.groupChatsDue(at)]);
  await notifications.forgetGroupChats(rideChats, gameChats);
  await Promise.all([rides.eraseGroupChats(rideChats), sports.eraseGroupChats(gameChats)]);
  const result = { dms: dms.length, rideChats: rideChats.length, gameChats: gameChats.length };
  // Counts only: never an id or anything about a person.
  log.info(result, 'chat clean-up');
  return result;
}
