import { describe, expect, it } from 'vitest';
import { createUploadInput, mediaReady, PHOTO_MAX_BYTES, uploadTicket } from './media';

const ID = '3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c';

describe('createUploadInput', () => {
  const ok = { kind: 'photo', contentType: 'image/jpeg', bytes: 1000, purpose: 'post' };

  it('accepts a JPEG photo up to PHOTO_MAX_BYTES, for a post or a listing', () => {
    expect(createUploadInput.parse(ok)).toEqual(ok);
    expect(createUploadInput.parse({ ...ok, bytes: PHOTO_MAX_BYTES, purpose: 'listing' }).purpose).toBe('listing');
  });

  it('rejects other kinds, types, sizes and purposes', () => {
    for (const bad of [
      { ...ok, kind: 'video' },
      { ...ok, contentType: 'image/png' },
      { ...ok, bytes: 0 },
      { ...ok, bytes: 1.5 },
      { ...ok, bytes: PHOTO_MAX_BYTES + 1 },
      { ...ok, purpose: 'lost' },
    ]) {
      expect(createUploadInput.safeParse(bad).success).toBe(false);
    }
  });
});

describe('uploadTicket and mediaReady', () => {
  it('parse what the API sends', () => {
    const ticket = {
      mediaId: ID,
      uploadUrl: `/api/media/local-upload/${ID}?token=abc`,
      headers: { 'Content-Type': 'image/jpeg' },
      expiresAt: '2026-12-02T10:10:00.000Z',
    };
    expect(uploadTicket.parse(ticket)).toEqual(ticket);
    expect(uploadTicket.safeParse({ ...ticket, mediaId: 'nope' }).success).toBe(false);
    expect(uploadTicket.safeParse({ ...ticket, expiresAt: 'tomorrow' }).success).toBe(false);

    const ready = { mediaId: ID, url: `/media/${ID}.jpg`, width: 1600, height: 1200 };
    expect(mediaReady.parse(ready)).toEqual(ready);
    expect(mediaReady.safeParse({ ...ready, width: 0 }).success).toBe(false);
  });
});
