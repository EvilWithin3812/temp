import { describe, expect, it } from 'vitest';
import { createPostInput, postMedia } from './feed';
import { createUploadInput, mediaReady, PHOTO_MAX_BYTES, uploadTicket, VIDEO_MAX_BYTES } from './media';

const ID = '3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c';

describe('createUploadInput', () => {
  const ok = { kind: 'photo', contentType: 'image/jpeg', bytes: 1000, purpose: 'post' };

  it('accepts a JPEG photo up to PHOTO_MAX_BYTES, for a post, a listing or a Lost & Found item', () => {
    expect(createUploadInput.parse(ok)).toEqual(ok);
    expect(createUploadInput.parse({ ...ok, bytes: PHOTO_MAX_BYTES, purpose: 'listing' }).purpose).toBe('listing');
    expect(createUploadInput.parse({ ...ok, purpose: 'lost' }).purpose).toBe('lost');
  });

  it('rejects other kinds, types, sizes and purposes', () => {
    for (const bad of [
      { ...ok, kind: 'video' }, // a video must say video/mp4
      { ...ok, kind: 'gif' },
      { ...ok, contentType: 'image/png' },
      { ...ok, bytes: 0 },
      { ...ok, bytes: 1.5 },
      { ...ok, bytes: PHOTO_MAX_BYTES + 1 },
      { ...ok, purpose: 'profile' },
    ]) {
      expect(createUploadInput.safeParse(bad).success).toBe(false);
    }
  });
});

describe('createUploadInput for videos', () => {
  const ok = { kind: 'video', contentType: 'video/mp4', bytes: 25_000_000, purpose: 'post' };

  it('accepts an MP4 for a post, up to VIDEO_MAX_BYTES', () => {
    expect(createUploadInput.parse(ok)).toEqual(ok);
    expect(createUploadInput.parse({ ...ok, bytes: VIDEO_MAX_BYTES }).bytes).toBe(VIDEO_MAX_BYTES);
  });

  it('rejects listings and Lost & Found, other types, a photo type, and anything over VIDEO_MAX_BYTES', () => {
    for (const bad of [
      { ...ok, purpose: 'listing' },
      { ...ok, purpose: 'lost' },
      { ...ok, contentType: 'video/quicktime' },
      { ...ok, contentType: 'image/jpeg' },
      { ...ok, bytes: VIDEO_MAX_BYTES + 1 },
      { ...ok, kind: 'photo' }, // a photo can't be an MP4 or this big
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

    const ready = { mediaId: ID, kind: 'photo', url: `/media/${ID}.jpg`, width: 1600, height: 1200 };
    expect(mediaReady.parse(ready)).toEqual(ready);
    expect(mediaReady.safeParse({ ...ready, width: 0 }).success).toBe(false);
    expect(mediaReady.safeParse({ ...ready, kind: undefined }).success).toBe(false);

    const video = { mediaId: ID, kind: 'video', url: `/media/${ID}.mp4`, width: 1280, height: 720, durationSec: 42.4 };
    expect(mediaReady.parse(video)).toEqual(video);
    expect(mediaReady.safeParse({ ...video, durationSec: 0 }).success).toBe(false);
  });
});

describe('videos on posts', () => {
  const base = { flair: 'meme', text: 'Watch', anonymous: true };
  const OTHER = '9a8ec84b-6257-4ac0-b923-3a75896017a2';

  it('createPostInput takes one video and its cover by id', () => {
    const input = { ...base, video: { mediaId: ID, posterId: OTHER } };
    expect(createPostInput.parse(input).video).toEqual({ mediaId: ID, posterId: OTHER });
    expect(createPostInput.safeParse({ ...base, video: { mediaId: ID } }).success).toBe(false);
    expect(createPostInput.safeParse({ ...base, video: { mediaId: 'x', posterId: OTHER } }).success).toBe(false);
  });

  it('postMedia parses the video shape the API sends', () => {
    const media = { kind: 'video', url: `/media/${ID}.mp4`, posterUrl: `/media/${OTHER}.jpg`, durationSec: 42.4, alt: 'Video, 0:42' };
    expect(postMedia.parse(media)).toEqual(media);
    expect(postMedia.safeParse({ ...media, posterUrl: '' }).success).toBe(false);
  });
});
