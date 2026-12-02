// CLI: `npm run admin:remove -- post <postId>` or `-- reply <postId> <replyId>` (root or apps/api).
// Removes through the services as the content role only (never identity). Never prints who wrote anything.
import { systemClock } from '../clock';
import { loadConfig } from '../config';
import { createModuleServices, createPgRepositories } from '../container';
import { createLogger } from '../log';
import { createMediaStorage } from '../modules/media';
import { ADMIN_REMOVE_USAGE, parseAdminRemoveArgs, runAdminRemove } from './adminRemove';
import { createPool } from './pool';

const cmd = parseAdminRemoveArgs(process.argv.slice(2));
if (!cmd) {
  console.error(ADMIN_REMOVE_USAGE);
  process.exit(1);
}

const config = loadConfig();
// Content role only, for identity too: circle_content can't read the identity schema, so the
// database itself guarantees this command can never find out who wrote something.
const contentPool = createPool(config.CONTENT_DATABASE_URL);
try {
  const repos = createPgRepositories({ identity: contentPool, content: contentPool });
  // Removing content never suspends anyone, so there are no sessions to revoke.
  const services = createModuleServices(repos, {
    now: systemClock,
    log: createLogger(),
    onRevoked: async () => {},
    // The API's photo storage (S3 with MEDIA_BUCKET, else MEDIA_DIR): removing a post deletes its photos.
    objects: createMediaStorage(config, systemClock).objects,
  });
  const result = await runAdminRemove(services, cmd);
  if (result.ok) console.warn(result.message);
  else {
    console.error(result.message);
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await contentPool.end();
}
