import { describe, expect, it } from 'vitest';
import { canRetry, photoGate, photoUploadsReducer as reduce, type PhotoEvent, type PhotoUpload } from './photoUploads';

const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
const run = (...events: PhotoEvent[]) => events.reduce<PhotoUpload[]>(reduce, []);

describe('photo upload lifecycle', () => {
  it('goes shrinking → uploading → ready, tracking progress', () => {
    let items = run({ type: 'added', key: 'a' });
    expect(items).toEqual([{ status: 'shrinking', key: 'a' }]);
    items = reduce(items, { type: 'shrunk', key: 'a', blob, preview: 'blob:a' });
    expect(items[0]).toMatchObject({ status: 'uploading', progress: 0, preview: 'blob:a' });
    items = reduce(items, { type: 'progress', key: 'a', fraction: 0.4 });
    expect(items[0]).toMatchObject({ status: 'uploading', progress: 0.4 });
    items = reduce(items, { type: 'uploaded', key: 'a', mediaId: 'm1' });
    expect(items[0]).toEqual({ status: 'ready', key: 'a', preview: 'blob:a', mediaId: 'm1' });
  });

  it('a failed upload keeps the shrunk copy and can be retried; a photo that would not open cannot', () => {
    const failedUpload = run({ type: 'added', key: 'a' }, { type: 'shrunk', key: 'a', blob }, { type: 'failed', key: 'a', message: 'Offline' });
    expect(failedUpload[0]).toMatchObject({ status: 'failed', blob, message: 'Offline' });
    expect(canRetry(failedUpload[0]!)).toBe(true);
    expect(reduce(failedUpload, { type: 'retried', key: 'a' })[0]).toMatchObject({ status: 'uploading', progress: 0, blob });

    const unreadable = run({ type: 'added', key: 'b' }, { type: 'failed', key: 'b', message: "Couldn't open that photo." });
    expect(canRetry(unreadable[0]!)).toBe(false);
    expect(reduce(unreadable, { type: 'retried', key: 'b' })[0]!.status).toBe('failed');
  });

  it('ignores events that do not fit the current state, and late results for removed photos', () => {
    const ready = run({ type: 'added', key: 'a' }, { type: 'shrunk', key: 'a', blob }, { type: 'uploaded', key: 'a', mediaId: 'm1' });
    expect(reduce(ready, { type: 'failed', key: 'a', message: 'x' })[0]!.status).toBe('ready');
    expect(reduce(ready, { type: 'progress', key: 'a', fraction: 0.1 })[0]!.status).toBe('ready');
    expect(run({ type: 'added', key: 'a' }, { type: 'uploaded', key: 'a', mediaId: 'm1' })[0]!.status).toBe('shrinking');

    const removed = run({ type: 'added', key: 'a' }, { type: 'removed', key: 'a' }, { type: 'shrunk', key: 'a', blob });
    expect(removed).toEqual([]);
    expect(run({ type: 'added', key: 'a' }, { type: 'added', key: 'b' }, { type: 'cleared' })).toEqual([]);
  });

  it('gates the post: ready ids in order, else what is in the way', () => {
    expect(photoGate([])).toEqual({ ok: true, ids: [] });
    const two = run(
      { type: 'added', key: 'a' }, { type: 'added', key: 'b' },
      { type: 'shrunk', key: 'b', blob }, { type: 'uploaded', key: 'b', mediaId: 'm2' },
    );
    expect(photoGate(two)).toEqual({ ok: false, missing: 'Uploading…' });
    const done = run(
      { type: 'added', key: 'a' }, { type: 'added', key: 'b' },
      { type: 'shrunk', key: 'b', blob }, { type: 'uploaded', key: 'b', mediaId: 'm2' },
      { type: 'shrunk', key: 'a', blob }, { type: 'uploaded', key: 'a', mediaId: 'm1' },
    );
    expect(photoGate(done)).toEqual({ ok: true, ids: ['m1', 'm2'] });
    expect(photoGate(reduce(two, { type: 'failed', key: 'a', message: 'x' }))).toEqual({ ok: false, missing: 'Retry or remove photo' });
  });
});
