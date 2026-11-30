import { LOST_PHOTO_MAX_BYTES } from '@circle/shared';

/** Longest side, then a smaller fallback if the first try is still too big. */
const ATTEMPTS = [
  { maxSide: 1280, quality: 0.82 },
  { maxSide: 1024, quality: 0.72 },
  { maxSide: 800, quality: 0.6 },
] as const;

export class PhotoError extends Error {}

/**
 * Turns a picked image into a JPEG small enough to upload. Re-drawing it on a canvas also drops
 * everything but the pixels: EXIF, GPS location, camera details. (The API strips metadata again.)
 * Browsers apply the photo's own rotation when decoding, so it comes out upright.
 */
export async function preparePhoto(file: Blob): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new PhotoError('Pick a photo (JPEG, PNG, HEIC…).');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new PhotoError("Couldn't open that photo. Try another one.");
  }
  try {
    for (const { maxSide, quality } of ATTEMPTS) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= LOST_PHOTO_MAX_BYTES) return blob;
    }
  } finally {
    bitmap.close();
  }
  throw new PhotoError("That photo is too large. Try another one.");
}
