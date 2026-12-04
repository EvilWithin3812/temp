// CLI: `npm run chats:cleanup` (root or apps/api). Runs the hourly chat clean-up once (decision 45):
// erases chats whose ride, game, listing or Lost & Found item is over long enough. Prints counts only.
import { systemClock } from '../clock';
import { loadConfig } from '../config';
import { runChatCleanup } from '../jobs/chatCleanup';
import { createRuntime } from '../runtime';

const runtime = createRuntime(loadConfig(process.env));
try {
  const result = await runChatCleanup({ ...runtime.services, log: runtime.log }, systemClock());
  console.warn(`Erased ${result.dms} DMs, ${result.rideChats} ride chats and ${result.gameChats} game chats.`);
} finally {
  await runtime.close();
}
