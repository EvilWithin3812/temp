import { describe, expect, it } from 'vitest';
import { stripJpegMetadata } from './photo';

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
