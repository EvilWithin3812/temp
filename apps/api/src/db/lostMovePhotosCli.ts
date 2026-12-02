// CLI: `npm run lost:move-photos` (root or apps/api). Moves Lost & Found photos from Postgres
// (`content.lost_item_photos`) into the media module (S3 or MEDIA_DIR), as the content role only.
// Safe to re-run: moved items are skipped. Prints counts and item ids, never who posted anything.
import { systemClock } from '../clock';
import { loadConfig } from '../config';
import { createModuleServices, createPgRepositories } from '../container';
import { createLogger } from '../log';
import { createPgLegacyLostPhotoSource, describeLegacyMove, moveLegacyLostPhotos } from '../modules/lostfound';
import { createMediaStorage } from '../modules/media';
import { createPool } from './pool';

const config = loadConfig();
// Content role only, for identity too: circle_content can't read the identity schema.
const contentPool = createPool(config.CONTENT_DATABASE_URL);
try {
  const repos = createPgRepositories({ identity: contentPool, content: contentPool });
  const services = createModuleServices(repos, {
    now: systemClock,
    log: createLogger(),
    onRevoked: async () => {},
    // The API's photo storage (S3 with MEDIA_BUCKET, else MEDIA_DIR): where the moved photos go.
    objects: createMediaStorage(config, systemClock).objects,
  });
  const result = await moveLegacyLostPhotos({ source: createPgLegacyLostPhotoSource(contentPool), media: services.media });
  console.warn(describeLegacyMove(result));
  if (result.failed.length) process.exitCode = 1;
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await contentPool.end();
}
