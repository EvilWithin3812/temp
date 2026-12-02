import type { MediaKind } from './types';

/**
 * Where an upload lives in object storage, and the URL it's served under. The same layout on S3
 * and on the local disk, so `/media/<id>.jpg` (photos) and `/media/<id>.mp4` (videos) work on AWS
 * (CloudFront → S3) and on localhost (the API serves the folder in dev). Keys hold only the random
 * media id, never anything about a person.
 */

/** File extension per kind. */
export const EXTENSIONS: Readonly<Record<MediaKind, string>> = { photo: 'jpg', video: 'mp4' };

/** Content type per kind (what the upload link is signed for and what the file is served as). */
export const CONTENT_TYPES: Readonly<Record<MediaKind, string>> = { photo: 'image/jpeg', video: 'video/mp4' };

/** The raw upload, straight from the phone; deleted once the checked copy is stored. */
export const rawKey = (mediaId: string, kind: MediaKind) => `uploads/${mediaId}.${EXTENSIONS[kind]}`;

/** The checked copy (photos: no metadata; videos: no location atoms), served forever (immutable). */
export const finalKey = (mediaId: string, kind: MediaKind) => `media/${mediaId}.${EXTENSIONS[kind]}`;

/** Same-origin path of the checked copy. */
export const publicUrl = (mediaId: string, kind: MediaKind) => `/${finalKey(mediaId, kind)}`;

export const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** `jpg|mp4`, for the key and file-name patterns. */
export const EXTENSION_PATTERN = Object.values(EXTENSIONS).join('|');

/** The kind a file extension stands for, or null. */
export function kindOfExtension(ext: string): MediaKind | null {
  const found = (Object.keys(EXTENSIONS) as MediaKind[]).find((k) => EXTENSIONS[k] === ext);
  return found ?? null;
}
