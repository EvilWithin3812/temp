import { describe, expect, it } from 'vitest';
import { canRetryVideo, coverUrlOf, videoGate, videoUploadReducer as reduce, type PreparedFiles, type VideoUpload } from './videoUpload';

const files: PreparedFiles = { video: new Blob(['v'], { type: 'video/mp4' }), cover: new Blob(['c']), coverUrl: 'blob:cover', durationSec: 12 };

const uploading = (): VideoUpload | null =>
  reduce(reduce(null, { type: 'picked', key: 'a' }), { type: 'prepared', key: 'a', files });

describe('video upload', () => {
  it('prepares, uploads cover and video, then is ready', () => {
    let v = reduce(null, { type: 'picked', key: 'a' });
    expect(v).toEqual({ status: 'preparing', key: 'a', progress: 0 });
    expect(videoGate(v)).toEqual({ ok: false, missing: 'Preparing video…' });
    v = reduce(v, { type: 'prepareProgress', key: 'a', fraction: 1.4 });
    expect(v).toMatchObject({ progress: 1 });
    v = reduce(v, { type: 'prepared', key: 'a', files });
    expect(v).toMatchObject({ status: 'uploading', progress: 0, done: {} });
    expect(videoGate(v)).toEqual({ ok: false, missing: 'Uploading…' });
    expect(coverUrlOf(v)).toBe('blob:cover');
    v = reduce(v, { type: 'videoUploaded', key: 'a', mediaId: 'm' });
    expect(v?.status).toBe('uploading'); // the cover isn't up yet
    v = reduce(v, { type: 'coverUploaded', key: 'a', posterId: 'p' });
    expect(v).toEqual({ status: 'ready', key: 'a', coverUrl: 'blob:cover', durationSec: 12, mediaId: 'm', posterId: 'p' });
    expect(videoGate(v)).toEqual({ ok: true, video: { mediaId: 'm', posterId: 'p' } });
  });

  it('a failed preparation can only be removed', () => {
    const v = reduce(reduce(null, { type: 'picked', key: 'a' }), { type: 'failed', key: 'a', message: 'Videos can be up to 2 minutes.' });
    expect(v).toMatchObject({ status: 'failed', message: 'Videos can be up to 2 minutes.' });
    expect(canRetryVideo(v)).toBe(false);
    expect(reduce(v, { type: 'retried', key: 'a' })).toBe(v);
    expect(videoGate(v)).toEqual({ ok: false, missing: "Can't use this video" });
    expect(reduce(v, { type: 'removed' })).toBeNull();
  });

  it('a failed upload retries with what already went up', () => {
    let v = reduce(uploading(), { type: 'coverUploaded', key: 'a', posterId: 'p' });
    v = reduce(v, { type: 'failed', key: 'a', message: "Couldn't reach Circle." });
    expect(canRetryVideo(v)).toBe(true);
    expect(videoGate(v)).toEqual({ ok: false, missing: 'Retry or remove video' });
    v = reduce(v, { type: 'retried', key: 'a' });
    expect(v).toMatchObject({ status: 'uploading', done: { posterId: 'p' }, progress: 0 });
    expect(reduce(v, { type: 'videoUploaded', key: 'a', mediaId: 'm' })).toMatchObject({ status: 'ready', posterId: 'p', mediaId: 'm' });
  });

  it('ignores late results for a removed or replaced video', () => {
    const replaced = reduce(uploading(), { type: 'picked', key: 'b' });
    expect(reduce(replaced, { type: 'videoUploaded', key: 'a', mediaId: 'm' })).toBe(replaced);
    expect(reduce(replaced, { type: 'prepared', key: 'a', files })).toBe(replaced);
    expect(reduce(null, { type: 'failed', key: 'a', message: 'x' })).toBeNull();
    expect(videoGate(null)).toEqual({ ok: false, missing: 'Add a video' });
  });
});
