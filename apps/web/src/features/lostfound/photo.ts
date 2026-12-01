import { LOST_PHOTO_MAX_BYTES } from '@circle/shared';
import { encodeJpeg, type JpegAttempt } from '../../lib/shrinkPhoto';

export { PhotoError } from '../../lib/shrinkPhoto';

/** Longest side, then a smaller fallback if the first try is still too big. */
const ATTEMPTS: readonly JpegAttempt[] = [
  { maxEdge: 1280, quality: 0.82 },
  { maxEdge: 1024, quality: 0.72 },
  { maxEdge: 800, quality: 0.6 },
];

/**
 * Turns a picked image into a JPEG small enough for a Lost & Found post. Re-drawing it on a canvas
 * drops everything but the pixels: EXIF, GPS location, camera details (`lib/shrinkPhoto`).
 */
export const preparePhoto = (file: Blob): Promise<Blob> => encodeJpeg(file, ATTEMPTS, LOST_PHOTO_MAX_BYTES);
