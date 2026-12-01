import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/errors';
import { appleMeta, box, ftyp, hdlr, largeBox, mdat, mp4, mvhd, ROTATE_90, trak, udtaWithXyz } from '../../testing/mp4';
import { inspectMp4 } from './mp4';

/** The `invalid` message `inspectMp4` throws, or null when it doesn't throw. */
function rejection(file: Buffer): string | null {
  try {
    inspectMp4(file);
    return null;
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('invalid');
    return (err as AppError).message;
  }
}

const LOCATION = /location data/;

describe('inspectMp4', () => {
  it('reads the duration (mvhd v0) and the video track size (not the audio track)', () => {
    expect(inspectMp4(mp4({ durationSec: 42.5, width: 1280, height: 720 }))).toEqual({
      durationSec: 42.5,
      width: 1280,
      height: 720,
    });
  });

  it('reads mvhd v1 (64-bit times) and other timescales', () => {
    expect(inspectMp4(mp4({ mvhdVersion: 1, timescale: 90_000, durationSec: 119.5 })).durationSec).toBe(119.5);
    expect(inspectMp4(mp4({ timescale: 600, durationSec: 3 })).durationSec).toBe(3);
  });

  it('reads tkhd v1, a 64-bit box size, and swaps a 90° rotated track', () => {
    const v1 = Buffer.concat([
      ftyp(),
      box('moov', mvhd(1000, 5000), trak('vide', { width: 720, height: 1280 }, { version: 1 })),
      largeBox('mdat', Buffer.alloc(32)),
    ]);
    expect(inspectMp4(v1)).toEqual({ durationSec: 5, width: 720, height: 1280 });
    const rotated = Buffer.concat([
      ftyp(),
      box('moov', mvhd(1000, 5000), trak('vide', { width: 1280, height: 720 }, { matrix: ROTATE_90 })),
      mdat(),
    ]);
    expect(inspectMp4(rotated)).toMatchObject({ width: 720, height: 1280 });
  });

  it('allows harmless metadata (an Apple key that is not a location, a udta title)', () => {
    const file = mp4({
      moovExtra: [
        appleMeta(['com.apple.quicktime.make']),
        box('udta', box('©nam', Buffer.from('clip'))),
      ],
    });
    expect(inspectMp4(file).durationSec).toBe(42);
  });

  it('rejects a ©xyz atom in moov/udta, in a track’s udta, or at the top level', () => {
    expect(rejection(mp4({ moovExtra: [udtaWithXyz()] }))).toMatch(LOCATION);
    const inTrack = Buffer.concat([
      ftyp(),
      box('moov', mvhd(1000, 1000), box('trak', trak('vide', { width: 640, height: 360 }).subarray(8), udtaWithXyz())),
      mdat(),
    ]);
    expect(rejection(inTrack)).toMatch(LOCATION);
    expect(rejection(mp4({ topExtra: [udtaWithXyz()] }))).toMatch(LOCATION);
  });

  it('rejects XMP metadata (uuid box with the XMP id, or XMP_) anywhere it is walked', () => {
    const xmpUuid = box('uuid', Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex'), Buffer.from('<x:xmpmeta/>'));
    expect(rejection(mp4({ topExtra: [xmpUuid] }))).toMatch(LOCATION);
    expect(rejection(mp4({ moovExtra: [box('udta', box('XMP_', Buffer.from('<x:xmpmeta/>')))] }))).toMatch(LOCATION);
    // Other uuid boxes are fine.
    expect(() => inspectMp4(mp4({ topExtra: [box('uuid', Buffer.alloc(16, 1), Buffer.from('x'))] }))).not.toThrow();
  });

  it('rejects 3GPP loci and "xyz " boxes, and ©xyz inside meta/ilst (ISO full-box meta)', () => {
    expect(rejection(mp4({ moovExtra: [box('udta', box('loci', Buffer.alloc(20)))] }))).toMatch(LOCATION);
    expect(rejection(mp4({ moovExtra: [box('udta', box('xyz ', Buffer.alloc(20)))] }))).toMatch(LOCATION);
    const isoMeta = box('meta', Buffer.alloc(4), hdlr('mdir'), box('ilst', box('©xyz', box('data', Buffer.alloc(8)))));
    expect(rejection(mp4({ moovExtra: [box('udta', isoMeta)] }))).toMatch(LOCATION);
  });

  it('rejects Apple location keys (com.apple.quicktime.location.ISO6709 and friends)', () => {
    const iso = appleMeta(['com.apple.quicktime.make', 'com.apple.quicktime.location.ISO6709']);
    expect(rejection(mp4({ moovExtra: [iso] }))).toMatch(LOCATION);
    const accuracy = appleMeta(['com.apple.quicktime.location.accuracy.horizontal']);
    expect(rejection(mp4({ topExtra: [accuracy] }))).toMatch(LOCATION);
  });

  it('rejects anything that is not an MP4 starting with ftyp', () => {
    for (const bad of [
      Buffer.alloc(0),
      Buffer.from('not a video at all'),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]), // a JPEG
      Buffer.concat([box('moov', mvhd(1000, 1000)), ftyp()]), // ftyp not first
    ]) {
      expect(rejection(bad)).toBe('The video must be an MP4.');
    }
  });

  it('rejects truncated and garbage box trees with 400, never a crash', () => {
    const good = mp4();
    for (const cut of [10, 40, 100, 200, good.length - 70, good.length - 1]) {
      expect(rejection(good.subarray(0, cut))).not.toBeNull();
    }
    const lying = Buffer.from(good);
    lying.writeUInt32BE(0xfffffff0, ftyp().length); // moov claims more than the file
    expect(rejection(lying)).toBe('The video must be an MP4.');
    const tooSmall = Buffer.from(good);
    tooSmall.writeUInt32BE(4, ftyp().length); // size below the header
    expect(rejection(tooSmall)).toBe('The video must be an MP4.');
    // Short mvhd / tkhd / hdlr / keys bodies.
    for (const moov of [
      box('moov', box('mvhd', Buffer.from([0, 0, 0, 0, 1]))),
      box('moov', mvhd(1000, 1000), box('trak', box('tkhd', Buffer.alloc(10)))),
      box('moov', mvhd(1000, 1000), box('trak', box('mdia', box('hdlr', Buffer.alloc(4))))),
      box('moov', box('meta', Buffer.alloc(4), box('keys', Buffer.alloc(8, 0xff)))),
      box('moov', box('mvhd', Buffer.from([7, 0, 0, 0]), Buffer.alloc(40))), // unknown version
    ]) {
      expect(rejection(Buffer.concat([ftyp(), moov]))).toBe('The video must be an MP4.');
    }
    // Random bytes after a valid ftyp.
    let seed = 7;
    const noise = Buffer.alloc(4096, 0).map(() => (seed = (seed * 1103515245 + 12345) & 0xff));
    expect(rejection(Buffer.concat([ftyp(), noise]))).not.toBeNull();
  });

  it('rejects absurdly deep nesting', () => {
    let nested = box('udta');
    for (let i = 0; i < 40; i++) nested = box('udta', nested);
    expect(rejection(Buffer.concat([ftyp(), box('moov', mvhd(1000, 1000), nested)]))).toBe('The video must be an MP4.');
  });

  it('rejects a file with no readable duration or no video track', () => {
    expect(rejection(mp4({ durationSec: 0 }))).toMatch(/how long/);
    expect(rejection(Buffer.concat([ftyp(), box('moov', mvhd(0, 1000), trak('vide', { width: 1, height: 1 }))]))).toMatch(
      /how long/,
    );
    const audioOnly = Buffer.concat([ftyp(), box('moov', mvhd(1000, 1000), trak('soun', { width: 0, height: 0 })), mdat()]);
    expect(rejection(audioOnly)).toBe('The video has no picture.');
  });
});
