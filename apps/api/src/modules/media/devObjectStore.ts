import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import { EXTENSION_PATTERN, finalKey, UUID_PATTERN } from './keys';
import type { ObjectStore } from './objectStore';
import type { MediaKind } from './types';

/** Path of the dev-only upload route (`routes.ts` → `localUploadRouter`), under `/api`. */
export const LOCAL_UPLOAD_PATH = '/api/media/local-upload';

/**
 * Object storage for localhost and tests: files in a folder (`MEDIA_DIR`) or in memory. Stands
 * in for S3, including the one-time upload link: `presignUpload` hands out
 * `/api/media/local-upload/<mediaId>?token=…`, which the dev-only route accepts once
 * (`acceptUpload`), checking the token, content type and exact length like S3's signature does.
 * Never used in production (config requires MEDIA_BUCKET there).
 */
export interface DevObjectStore extends ObjectStore {
  /** Stores a raw upload sent to a `presignUpload` link. 403 bad/used/expired link, 400 wrong type or size. */
  acceptUpload(mediaId: string, token: string, contentType: string | undefined, body: Buffer): Promise<void>;
  /** The checked copy (what `/media/<id>.jpg` or `/media/<id>.mp4` serves), or null. */
  readPublic(mediaId: string, kind: MediaKind): Promise<Buffer | null>;
}

/** Raw bytes by key. Keys are only ever `uploads/<uuid>.<jpg|mp4>` or `media/<uuid>.<jpg|mp4>`. */
interface Backend {
  read(key: string): Promise<Buffer | null>;
  write(key: string, body: Buffer): Promise<void>;
  remove(key: string): Promise<void>;
}

const KEY = new RegExp(`^(uploads|media)/${UUID_PATTERN}\\.(${EXTENSION_PATTERN})$`);
const RAW_KEY = new RegExp(`^uploads/(${UUID_PATTERN})\\.(${EXTENSION_PATTERN})$`);

function checkedKey(key: string): string {
  if (!KEY.test(key)) throw new Error('Not a media key');
  return key;
}

interface PendingUpload {
  key: string;
  contentType: string;
  bytes: number;
  expiresAt: number;
}

function createDevObjectStore(backend: Backend, now: Clock): DevObjectStore {
  /** token → the upload it allows. One-time: taken out when used. Lost on restart (links last 10 minutes). */
  const pending = new Map<string, PendingUpload>();
  const badLink = () => new AppError('forbidden', 'This upload link is not valid any more.');

  return {
    async presignUpload(key, { contentType, bytes, expiresInSec }) {
      const mediaId = RAW_KEY.exec(checkedKey(key))?.[1];
      if (!mediaId) throw new Error('Uploads go to uploads/<id>.<ext>');
      const token = randomBytes(32).toString('base64url');
      pending.set(token, { key, contentType, bytes, expiresAt: now().getTime() + expiresInSec * 1000 });
      return { url: `${LOCAL_UPLOAD_PATH}/${mediaId}?token=${token}`, headers: { 'Content-Type': contentType } };
    },
    get: async (key) => backend.read(checkedKey(key)),
    put: async (key, body) => backend.write(checkedKey(key), body),
    async copy(from, to) {
      const body = await backend.read(checkedKey(from));
      if (!body) throw new Error('Nothing to copy');
      await backend.write(checkedKey(to), body);
    },
    delete: async (key) => backend.remove(checkedKey(key)),

    async acceptUpload(mediaId, token, contentType, body) {
      const upload = pending.get(token);
      if (!upload || RAW_KEY.exec(upload.key)?.[1] !== mediaId) throw badLink();
      pending.delete(token);
      if (upload.expiresAt <= now().getTime()) throw badLink();
      if (contentType !== upload.contentType) throw new AppError('invalid', `Send the file as ${upload.contentType}.`);
      if (body.length !== upload.bytes) throw new AppError('invalid', 'The file is not the size this link was made for.');
      await backend.write(upload.key, body);
    },

    readPublic: async (mediaId, kind) => backend.read(checkedKey(finalKey(mediaId, kind))),
  };
}

/** Files under `dir` (`MEDIA_DIR`, default `apps/api/.media`, git-ignored). */
export function createDiskObjectStore(dir: string, now: Clock): DevObjectStore {
  const file = (key: string) => path.join(dir, key);
  return createDevObjectStore(
    {
      async read(key) {
        try {
          return await readFile(file(key));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
          throw err;
        }
      },
      async write(key, body) {
        await mkdir(path.dirname(file(key)), { recursive: true });
        await writeFile(file(key), body);
      },
      async remove(key) {
        await rm(file(key), { force: true });
      },
    },
    now,
  );
}

/** In memory, for unit tests. `keys()` shows what is stored. */
export function createMemoryObjectStore(now: Clock): DevObjectStore & { keys(): string[] } {
  const objects = new Map<string, Buffer>();
  const store = createDevObjectStore(
    {
      read: async (key) => objects.get(key) ?? null,
      write: async (key, body) => void objects.set(key, Buffer.from(body)),
      remove: async (key) => void objects.delete(key),
    },
    now,
  );
  return { ...store, keys: () => [...objects.keys()].sort() };
}
