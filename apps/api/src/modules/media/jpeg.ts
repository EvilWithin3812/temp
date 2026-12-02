import { AppError } from '../../http/errors';

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const COM = 0xfe;

/** APP1–APP15 (EXIF, GPS, XMP, ICC, maker notes…) and comments. APP0 (JFIF) is kept. */
const isMetadata = (marker: number) => (marker >= 0xe1 && marker <= 0xef) || marker === COM;
/** RSTn and TEM have no length. */
const isStandalone = (marker: number) => (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01;
/** Start of frame (any coding): C0–CF except DHT (C4), JPG (C8) and DAC (CC). */
const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

const notAJpeg = () => new AppError('invalid', 'The photo must be a JPEG.');

/**
 * Returns the JPEG without its metadata segments, so a photo can never carry the poster's
 * location, device or name. The web app already re-encodes photos (which drops EXIF); this is
 * the server-side guarantee. Throws `invalid` for anything that isn't a well-formed JPEG.
 * Used by Lost & Found photos and by the media module.
 */
export function stripJpegMetadata(input: Buffer): Buffer {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== SOI) throw notAJpeg();
  const parts: Buffer[] = [input.subarray(0, 2)];
  let i = 2;
  while (i < input.length) {
    if (input[i] !== 0xff) throw notAJpeg();
    while (input[i + 1] === 0xff) i++; // fill bytes
    const marker = input[i + 1];
    if (marker === undefined) throw notAJpeg();
    if (marker === EOI) {
      parts.push(Buffer.from([0xff, EOI]));
      return Buffer.concat(parts);
    }
    if (isStandalone(marker)) {
      parts.push(input.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > input.length) throw notAJpeg();
    const end = i + 2 + input.readUInt16BE(i + 2);
    if (end > input.length || end < i + 4) throw notAJpeg();
    if (!isMetadata(marker)) parts.push(input.subarray(i, end));
    i = end;
    if (marker === SOS) {
      // Entropy-coded data runs to the next marker (FF followed by neither 00 nor RSTn).
      let j = i;
      while (j < input.length - 1) {
        const next = input[j + 1]!;
        if (input[j] === 0xff && next !== 0x00 && !(next >= 0xd0 && next <= 0xd7)) break;
        j++;
      }
      parts.push(input.subarray(i, j));
      i = j;
    }
  }
  throw notAJpeg(); // no EOI
}

/**
 * Width and height from the JPEG's start-of-frame segment (read before the first scan).
 * Throws `invalid` if the file isn't a JPEG or has no frame header, or a zero size.
 */
export function jpegDimensions(input: Buffer): { width: number; height: number } {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== SOI) throw notAJpeg();
  let i = 2;
  while (i + 4 <= input.length) {
    if (input[i] !== 0xff) throw notAJpeg();
    while (input[i + 1] === 0xff) i++; // fill bytes
    const marker = input[i + 1];
    if (marker === undefined || marker === EOI || marker === SOS) break;
    if (isStandalone(marker)) {
      i += 2;
      continue;
    }
    if (i + 4 > input.length) break;
    const length = input.readUInt16BE(i + 2);
    if (length < 2) break;
    if (isStartOfFrame(marker)) {
      // Segment: length (2), precision (1), height (2), width (2), …
      if (length < 7 || i + 9 > input.length) break;
      const height = input.readUInt16BE(i + 5);
      const width = input.readUInt16BE(i + 7);
      if (width === 0 || height === 0) break;
      return { width, height };
    }
    i += 2 + length;
  }
  throw notAJpeg();
}
