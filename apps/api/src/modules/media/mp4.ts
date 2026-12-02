import { AppError } from '../../http/errors';

/**
 * Reads what the API needs from an MP4 (ISO base media file) and refuses one that carries a
 * location. The phone's re-mux (WebCodecs) shouldn't write any location; this is the server-side
 * guarantee, like `jpeg.ts` for photos. Pure: a Buffer in, facts out, `invalid` (400) for anything
 * else, including truncated or garbage input.
 *
 * It walks the box tree (never the media data in `mdat`):
 * - The first box must be `ftyp`.
 * - Location: any `©xyz` (QuickTime/Android), `loci` (3GPP) or `xyz ` box anywhere in the walked
 *   tree (`moov`, `trak`, `mdia`, `minf`, `udta`, `meta`, `ilst`, at any of those levels or the
 *   top), or an Apple metadata key (`meta`/`keys`) starting `com.apple.quicktime.location`
 *   (e.g. `….location.ISO6709`).
 * - Duration: `moov/mvhd` timescale and duration (version 0 and 1).
 * - Size: the first video track's `tkhd` width and height (16.16 fixed point), the track being
 *   the first whose `mdia/hdlr` handler is `vide`; swapped when its matrix turns it 90° or 270°.
 */

export interface Mp4Facts {
  /** Seconds, to the millisecond. */
  durationSec: number;
  width: number;
  height: number;
}

const notMp4 = () => new AppError('invalid', 'The video must be an MP4.');
const hasLocation = () =>
  new AppError('invalid', 'This video has location data in it, so it can’t be posted. Try sharing it again.');

/** Box types that are themselves a location. Latin-1, so `©` is the byte 0xA9. */
const LOCATION_BOXES = new Set(['©xyz', 'loci', 'xyz ']);
/** Apple metadata keys for location (ISO6709, accuracy, body, name, …). */
const LOCATION_KEY_PREFIX = 'com.apple.quicktime.location';
/** XMP can carry GPS too: refuse it outright (a phone re-mux never writes it). */
const XMP_UUID = Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex');
const isXmp = (buf: Buffer, box: Box) =>
  box.type === 'XMP_' || (box.type === 'uuid' && box.end - box.body >= 16 && buf.subarray(box.body, box.body + 16).equals(XMP_UUID));
/** Boxes whose children are walked. `meta` is handled on its own (full box or not). */
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'udta', 'ilst']);
/** Deeper than any real file nests; stops a crafted file from exhausting the stack. */
const MAX_DEPTH = 16;

interface Box {
  type: string;
  /** First byte after the header. */
  body: number;
  /** One past the last byte. */
  end: number;
}

interface Track {
  handler: string | null;
  size: { width: number; height: number } | null;
}

interface Found {
  timescale: number | null;
  duration: number | null;
  video: { width: number; height: number } | null;
}

/** The boxes in `buf[from, to)`, in order. Throws `notMp4` when one doesn't fit. */
function boxesIn(buf: Buffer, from: number, to: number): Box[] {
  const out: Box[] = [];
  let i = from;
  while (i < to) {
    if (to - i < 8) throw notMp4();
    let size = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    let header = 8;
    if (size === 1) {
      if (to - i < 16) throw notMp4();
      const large = buf.readBigUInt64BE(i + 8);
      if (large > BigInt(to - i)) throw notMp4();
      size = Number(large);
      header = 16;
    } else if (size === 0) {
      size = to - i; // to the end of the enclosing box (or file)
    }
    if (size < header || i + size > to) throw notMp4();
    out.push({ type, body: i + header, end: i + size });
    i += size;
  }
  return out;
}

/** `keys` (full box): entry count, then [size, namespace, key] entries. */
function checkKeys(buf: Buffer, box: Box): void {
  if (box.end - box.body < 8) throw notMp4();
  const count = buf.readUInt32BE(box.body + 4);
  let i = box.body + 8;
  for (let n = 0; n < count; n++) {
    if (box.end - i < 8) throw notMp4();
    const size = buf.readUInt32BE(i);
    if (size < 8 || i + size > box.end) throw notMp4();
    const key = buf.toString('latin1', i + 8, i + size);
    if (key.startsWith(LOCATION_KEY_PREFIX)) throw hasLocation();
    i += size;
  }
}

/** `mvhd` (full box): timescale and duration, version 0 (32-bit) or 1 (64-bit times). */
function readMvhd(buf: Buffer, box: Box, found: Found): void {
  const version = box.end > box.body ? buf[box.body] : undefined;
  if (version === 0) {
    if (box.end - box.body < 20) throw notMp4();
    found.timescale = buf.readUInt32BE(box.body + 12);
    const d = buf.readUInt32BE(box.body + 16);
    found.duration = d === 0xffffffff ? null : d; // all ones: unknown
  } else if (version === 1) {
    if (box.end - box.body < 32) throw notMp4();
    found.timescale = buf.readUInt32BE(box.body + 20);
    const d = buf.readBigUInt64BE(box.body + 24);
    found.duration = d === 0xffffffffffffffffn ? null : Number(d);
  } else {
    throw notMp4();
  }
}

/** `tkhd` (full box): the 16.16 width and height after the matrix. */
function readTkhd(buf: Buffer, box: Box): { width: number; height: number } {
  const version = box.end > box.body ? buf[box.body] : undefined;
  const matrixAt = version === 0 ? 40 : version === 1 ? 52 : -1;
  if (matrixAt < 0 || box.end - box.body < matrixAt + 44) throw notMp4();
  const m = box.body + matrixAt;
  const [a, b] = [buf.readInt32BE(m), buf.readInt32BE(m + 4)];
  const width = Math.round(buf.readUInt32BE(m + 36) / 0x10000);
  const height = Math.round(buf.readUInt32BE(m + 40) / 0x10000);
  const quarterTurn = a === 0 && Math.abs(b) === 0x10000;
  return quarterTurn ? { width: height, height: width } : { width, height };
}

/** `hdlr` (full box): pre_defined, then the handler type (`vide`, `soun`, `mdta`, …). */
function readHandler(buf: Buffer, box: Box): string {
  if (box.end - box.body < 12) throw notMp4();
  return buf.toString('latin1', box.body + 8, box.body + 12);
}

/**
 * ISO `meta` is a full box (4 bytes of version and flags first); QuickTime's `meta` is a plain
 * container. A full box starts with version 0 and flags 0, a plain one with a child box's size.
 */
function metaChildrenStart(buf: Buffer, box: Box): number {
  if (box.end - box.body < 4) throw notMp4();
  return buf.readUInt32BE(box.body) === 0 ? box.body + 4 : box.body;
}

function walk(buf: Buffer, from: number, to: number, parent: string, depth: number, found: Found, track: Track | null) {
  if (depth > MAX_DEPTH) throw notMp4();
  for (const box of boxesIn(buf, from, to)) {
    if (LOCATION_BOXES.has(box.type) || isXmp(buf, box)) throw hasLocation();
    switch (box.type) {
      case 'mvhd':
        if (parent === 'moov') readMvhd(buf, box, found);
        break;
      case 'trak': {
        const t: Track = { handler: null, size: null };
        walk(buf, box.body, box.end, box.type, depth + 1, found, t);
        if (!found.video && t.handler === 'vide' && t.size) found.video = t.size;
        break;
      }
      case 'tkhd':
        if (track && parent === 'trak') track.size = readTkhd(buf, box);
        break;
      case 'hdlr':
        if (track && parent === 'mdia') track.handler = readHandler(buf, box);
        break;
      case 'keys':
        checkKeys(buf, box);
        break;
      case 'meta':
        walk(buf, metaChildrenStart(buf, box), box.end, box.type, depth + 1, found, track);
        break;
      default:
        if (CONTAINERS.has(box.type)) walk(buf, box.body, box.end, box.type, depth + 1, found, track);
    }
  }
}

/** Duration and size of an MP4; throws `invalid` if it isn't one, carries a location, or lacks either. */
export function inspectMp4(input: Buffer): Mp4Facts {
  const found: Found = { timescale: null, duration: null, video: null };
  try {
    if (input.length < 8 || input.toString('latin1', 4, 8) !== 'ftyp') throw notMp4();
    walk(input, 0, input.length, '', 0, found, null);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw notMp4(); // a read past a bound we didn't foresee is still a bad file, not a 500
  }
  const { timescale, duration, video } = found;
  if (!timescale || !duration) throw new AppError('invalid', 'Couldn’t read how long the video is.');
  const durationSec = Math.round((duration / timescale) * 1000) / 1000;
  if (!(durationSec > 0)) throw new AppError('invalid', 'Couldn’t read how long the video is.');
  if (!video || video.width < 1 || video.height < 1) throw new AppError('invalid', 'The video has no picture.');
  return { durationSec, ...video };
}
