import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Clock } from '../../clock';
import type { Config } from '../../config';
import { createDiskObjectStore, type DevObjectStore } from './devObjectStore';
import type { ObjectStore } from './objectStore';
import { createS3ObjectStore } from './s3ObjectStore';

/** `apps/api/.media` (git-ignored), wherever the API is started from. */
const DEFAULT_MEDIA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.media');

/**
 * Where photos are stored: S3 when MEDIA_BUCKET is set (always in production), otherwise a
 * local folder, which also needs the dev-only upload and file routes (`local`).
 */
export function createMediaStorage(
  config: Pick<Config, 'MEDIA_BUCKET' | 'MEDIA_DIR'>,
  now: Clock,
): { objects: ObjectStore; local: DevObjectStore | null } {
  if (config.MEDIA_BUCKET) return { objects: createS3ObjectStore(config.MEDIA_BUCKET), local: null };
  const local = createDiskObjectStore(config.MEDIA_DIR ?? DEFAULT_MEDIA_DIR, now);
  return { objects: local, local };
}
