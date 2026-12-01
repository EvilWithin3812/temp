import { describe, expect, it } from 'vitest';
import { jpegDimensions, stripJpegMetadata } from './jpeg';

const seg = (marker: number, payload: number[]) => {
  const len = payload.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...payload];
};
const ascii = (s: string) => [...Buffer.from(s, 'latin1')];

const jfif = seg(0xe0, ascii('JFIF\0'));
const exif = seg(0xe1, ascii('Exif\0\0GPS 28.45N 77.58E'));
const comment = seg(0xfe, ascii('Shot by Kabir'));
const quant = seg(0xdb, [0, 1, 2, 3]);
// Scan header, then entropy data with a stuffed FF00 and a restart marker.
const scan = [...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];
const jpeg = (...segments: number[][]) => Buffer.from([0xff, 0xd8, ...segments.flat(), 0xff, 0xd9]);

describe('stripJpegMetadata', () => {
  it('drops EXIF (incl. GPS) and comments, keeps the image segments byte for byte', () => {
    const out = stripJpegMetadata(jpeg(jfif, exif, comment, quant, scan));
    expect(out).toEqual(jpeg(jfif, quant, scan));
    expect(out.toString('latin1')).not.toMatch(/Exif|GPS|Kabir/);
  });

  it('also drops metadata after the first scan', () => {
    expect(stripJpegMetadata(jpeg(quant, scan, exif, scan))).toEqual(jpeg(quant, scan, scan));
  });

  it('rejects anything that is not a well-formed JPEG', () => {
    expect(() => stripJpegMetadata(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'))).toThrow('The photo must be a JPEG.');
    expect(() => stripJpegMetadata(Buffer.from([0xff, 0xd8, ...quant]))).toThrow('JPEG'); // no EOI
    expect(() => stripJpegMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x40, 1]))).toThrow('JPEG'); // truncated
    expect(() => stripJpegMetadata(Buffer.alloc(0))).toThrow('JPEG');
  });
});

describe('jpegDimensions', () => {
  // SOF0: precision 8, height 300, width 400, 1 component.
  const sof0 = seg(0xc0, [8, 0x01, 0x2c, 0x01, 0x90, 1, 1, 0x11, 0]);
  // A progressive frame (SOF2), 1600 × 1200.
  const sof2 = seg(0xc2, [8, 0x04, 0xb0, 0x06, 0x40, 1, 1, 0x11, 0]);
  const huffman = seg(0xc4, [0, 1, 2]); // DHT shares the C-range but is not a frame

  it('reads width and height from the frame header, after any other segments', () => {
    expect(jpegDimensions(jpeg(jfif, exif, quant, huffman, sof0, scan))).toEqual({ width: 400, height: 300 });
    expect(jpegDimensions(jpeg(jfif, sof2, scan))).toEqual({ width: 1600, height: 1200 });
  });

  it('rejects a JPEG without a frame header, a zero size, or not a JPEG', () => {
    expect(() => jpegDimensions(jpeg(jfif, quant, scan))).toThrow('JPEG');
    expect(() => jpegDimensions(jpeg(seg(0xc0, [8, 0, 0, 0, 10, 1, 1, 0x11, 0]), scan))).toThrow('JPEG');
    expect(() => jpegDimensions(Buffer.from('GIF89a', 'latin1'))).toThrow('JPEG');
    expect(() => jpegDimensions(Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8]))).toThrow('JPEG'); // truncated
  });
});
