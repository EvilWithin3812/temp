/**
 * Where a photo lives in object storage, and the URL it's served under. The same layout on S3
 * and on the local disk, so `/media/<id>.jpg` works on AWS (CloudFront → S3) and on localhost
 * (the API serves the folder in dev). Keys hold only the random media id, never anything about a person.
 */

/** The raw upload, straight from the phone; deleted once the clean copy is stored. */
export const rawKey = (mediaId: string) => `uploads/${mediaId}.jpg`;

/** The clean copy (no metadata), served forever (immutable). */
export const finalKey = (mediaId: string) => `media/${mediaId}.jpg`;

/** Same-origin path of the clean copy. */
export const publicUrl = (mediaId: string) => `/${finalKey(mediaId)}`;

export const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
