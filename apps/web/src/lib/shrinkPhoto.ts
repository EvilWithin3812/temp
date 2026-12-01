import { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE } from '@circle/shared';

/** One encoding try: longest edge and JPEG quality. */
export interface JpegAttempt {
  maxEdge: number;
  quality: number;
}

/** A photo we can't use, with a message for the student. */
export class PhotoError extends Error {}

/** Feed and Buy & Sell photos: full size first, then once more at a lower quality. */
const PHOTO_ATTEMPTS: readonly JpegAttempt[] = [
  { maxEdge: PHOTO_MAX_EDGE, quality: 0.85 },
  { maxEdge: PHOTO_MAX_EDGE, quality: 0.7 },
];

/** Shrinks a picked photo for a post or a listing (`./media` contract). */
export const shrinkPhoto = (file: Blob): Promise<Blob> => encodeJpeg(file, PHOTO_ATTEMPTS, PHOTO_MAX_BYTES);

type Decoded = { source: CanvasImageSource; width: number; height: number; close(): void };

/** Decodes upright (the photo's own rotation applied). `createImageBitmap` first, an `<img>` if that fails. */
async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Fall through to <img>, which some browsers decode more formats with (e.g. HEIC on Safari).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Re-draws a picked image on a canvas and encodes it as JPEG, trying each attempt in turn until
 * one fits `maxBytes`. Re-drawing keeps only the pixels: EXIF, GPS location and camera details
 * are dropped (the API strips metadata again).
 */
export async function encodeJpeg(file: Blob, attempts: readonly JpegAttempt[], maxBytes: number): Promise<Blob> {
  // Some systems give HEIC files no type; let the decoder decide for those.
  if (file.type && !file.type.startsWith('image/')) throw new PhotoError('Pick a photo (JPEG, PNG, HEIC…).');
  let image: Decoded;
  try {
    image = await decode(file);
  } catch {
    throw new PhotoError("Couldn't open that photo. Try another one.");
  }
  try {
    return await drawJpeg(image, attempts, maxBytes);
  } finally {
    image.close();
  }
}

/**
 * A video frame (e.g. a canvas holding a video's first frame) as a post photo: the same sizes and
 * byte limit as `shrinkPhoto`. Used for a video's cover.
 */
export const encodeFrame = (source: CanvasImageSource, width: number, height: number): Promise<Blob> =>
  drawJpeg({ source, width, height }, PHOTO_ATTEMPTS, PHOTO_MAX_BYTES);

/** Draws the image on a canvas per attempt (longest edge ≤ `maxEdge`, never larger) until a JPEG fits `maxBytes`. */
async function drawJpeg(image: Omit<Decoded, 'close'>, attempts: readonly JpegAttempt[], maxBytes: number): Promise<Blob> {
  for (const { maxEdge, quality } of attempts) {
    const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= maxBytes) return blob;
  }
  throw new PhotoError('That photo is too large. Try another one.');
}
