/**
 * Object storage port of the media module: S3 on AWS (`s3ObjectStore.ts`), a local folder or
 * memory in dev and tests (`devObjectStore.ts`). Keys come from `keys.ts`.
 */
export interface ObjectStore {
  /**
   * A link to PUT exactly `bytes` bytes of `contentType` to `key`, valid for `expiresInSec`. The
   * client sends `headers` with it (the browser adds Content-Length itself).
   */
  presignUpload(
    key: string,
    opts: { contentType: string; bytes: number; expiresInSec: number },
  ): Promise<{ url: string; headers: Record<string, string> }>;
  /** The object, or null if there is none. */
  get(key: string): Promise<Buffer | null>;
  put(key: string, body: Buffer, opts: { contentType: string; cacheControl: string }): Promise<void>;
  /**
   * Copies `from` to `to` inside the store (S3: CopyObject, so a video isn't uploaded again),
   * with `to` getting the given content type and cache headers. `from` stays; delete it after.
   */
  copy(from: string, to: string, opts: { contentType: string; cacheControl: string }): Promise<void>;
  /** Idempotent: deleting a missing object is fine. */
  delete(key: string): Promise<void>;
}
