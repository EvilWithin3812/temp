/**
 * Hand-built MP4 (ISO base media) files for tests: just the boxes the media module reads (ftyp,
 * moov/mvhd, trak/tkhd, mdia/hdlr, udta, meta/keys/ilst) and a small `mdat`. Not playable.
 */

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
};
const u64 = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(n);
  return b;
};
const fourcc = (type: string) => Buffer.from(type, 'latin1');

/** A box: 32-bit size, type, then its payload or children. */
export function box(type: string, ...payload: Buffer[]): Buffer {
  const body = Buffer.concat(payload);
  return Buffer.concat([u32(8 + body.length), fourcc(type), body]);
}

/** A box with the 64-bit size form (size field 1). */
export function largeBox(type: string, ...payload: Buffer[]): Buffer {
  const body = Buffer.concat(payload);
  return Buffer.concat([u32(1), fourcc(type), u64(BigInt(16 + body.length)), body]);
}

const fullBox = (type: string, version: number, ...payload: Buffer[]) =>
  box(type, Buffer.from([version, 0, 0, 0]), ...payload);

const IDENTITY = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
/** 90° clockwise, as phones write for portrait video. */
export const ROTATE_90 = [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000];
const matrix = (m: number[]) => Buffer.concat(m.map((v) => u32(v)));

export function mvhd(timescale: number, duration: number | bigint, version: 0 | 1 = 0): Buffer {
  const times =
    version === 0
      ? [u32(0), u32(0), u32(timescale), u32(Number(duration))]
      : [u64(0n), u64(0n), u32(timescale), u64(BigInt(duration))];
  // rate, volume, reserved, matrix, pre_defined, next_track_ID
  return fullBox('mvhd', version, ...times, u32(0x10000), Buffer.from([1, 0]), Buffer.alloc(10), matrix(IDENTITY), Buffer.alloc(24), u32(2));
}

export function tkhd(width: number, height: number, opts: { version?: 0 | 1; matrix?: number[] } = {}): Buffer {
  const version = opts.version ?? 0;
  const head =
    version === 0
      ? [u32(0), u32(0), u32(1), u32(0), u32(0)]
      : [u64(0n), u64(0n), u32(1), u32(0), u64(0n)];
  return fullBox(
    'tkhd',
    version,
    ...head,
    Buffer.alloc(8), // reserved
    Buffer.alloc(8), // layer, alternate_group, volume, reserved
    matrix(opts.matrix ?? IDENTITY),
    u32(Math.round(width * 0x10000)),
    u32(Math.round(height * 0x10000)),
  );
}

export const hdlr = (handler: string) => fullBox('hdlr', 0, u32(0), fourcc(handler), Buffer.alloc(12), Buffer.from([0]));

/** A track: tkhd and mdia/hdlr (plus minf, empty). */
export const trak = (handler: string, size: { width: number; height: number }, tk: Parameters<typeof tkhd>[2] = {}) =>
  box('trak', tkhd(size.width, size.height, tk), box('mdia', hdlr(handler), box('minf')));

/** Apple's metadata: QuickTime `meta` (no version) with an `mdta` handler, `keys` and `ilst`. */
export function appleMeta(keys: string[]): Buffer {
  const entries = keys.map((k) => Buffer.concat([u32(8 + k.length), fourcc('mdta'), Buffer.from(k, 'latin1')]));
  // ilst items are named by their 1-based key index.
  const items = keys.map((_, i) => box(String.fromCharCode(0, 0, 0, i + 1), box('data', u32(1), u32(0), Buffer.from('x'))));
  return box('meta', hdlr('mdta'), fullBox('keys', 0, u32(keys.length), ...entries), box('ilst', ...items));
}

export const ftyp = () => box('ftyp', fourcc('isom'), u32(0x200), fourcc('isom'), fourcc('iso2'), fourcc('avc1'), fourcc('mp41'));
export const mdat = (bytes = 64) => box('mdat', Buffer.alloc(bytes, 0x5a));

export interface Mp4Options {
  timescale?: number;
  durationSec?: number;
  mvhdVersion?: 0 | 1;
  width?: number;
  height?: number;
  /** Extra boxes inside `moov`, after the tracks (e.g. `udta`). */
  moovExtra?: Buffer[];
  /** Extra top-level boxes after `mdat`. */
  topExtra?: Buffer[];
}

/** An MP4 like the phone's 720p copy: an audio track first, then the video track. */
export function mp4(opts: Mp4Options = {}): Buffer {
  const timescale = opts.timescale ?? 1000;
  const duration = Math.round((opts.durationSec ?? 42) * timescale);
  const size = { width: opts.width ?? 1280, height: opts.height ?? 720 };
  const moov = box(
    'moov',
    mvhd(timescale, duration, opts.mvhdVersion ?? 0),
    trak('soun', { width: 0, height: 0 }),
    trak('vide', size),
    ...(opts.moovExtra ?? []),
  );
  return Buffer.concat([ftyp(), moov, mdat(), ...(opts.topExtra ?? [])]);
}

/** Android / QuickTime style location: `moov/udta/©xyz` ("+28.4595+077.5960/"). */
export const udtaWithXyz = () =>
  box('udta', box('©xyz', Buffer.from([0, 18, 0x15, 0xc7]), Buffer.from('+28.4595+077.5960/', 'latin1')));
