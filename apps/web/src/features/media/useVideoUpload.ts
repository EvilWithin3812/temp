import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { ApiError, useApi } from '../../api';
import { prepareVideo, VideoError, videoCover } from '../../lib/prepareVideo';
import {
  canRetryVideo, videoGate, videoUploadReducer, type PreparedFiles, type UploadedIds, type VideoGate, type VideoUpload,
} from './videoUpload';

export interface VideoUploadHandle {
  video: VideoUpload | null;
  /** Ready to attach (`{ mediaId, posterId }`), or what's still in the way. */
  gate: VideoGate;
  /** Prepares the picked file, then uploads it and its cover. Replaces any video already picked. */
  pick(file: File): void;
  remove(): void;
  retry(): void;
}

const objectUrl = (blob: Blob): string | undefined =>
  typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : undefined;
const revoke = (url: string | undefined) => {
  if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
};
const uploadError = (err: unknown) => (err instanceof ApiError ? err.message : "Couldn't upload. Try again.");

/**
 * The one video of a post. Runs it through `videoUpload.ts` (preparing → uploading → ready |
 * failed) and owns the cover's object URL (revoked on remove, replace and unmount). Removing
 * cancels nothing on the server; whatever finishes later for that pick is ignored.
 */
export function useVideoUpload(): VideoUploadHandle {
  const api = useApi();
  const [video, dispatch] = useReducer(videoUploadReducer, null);
  const nextKey = useRef(0);
  /** The current pick, or null when none; work for any other key is stale. */
  const current = useRef<string | null>(null);
  const coverUrl = useRef<string | undefined>(undefined);

  const forget = useCallback(() => {
    current.current = null;
    revoke(coverUrl.current);
    coverUrl.current = undefined;
  }, []);
  useEffect(() => forget, [forget]);

  /** Sends what isn't up yet: the cover (a photo) and the video, side by side. */
  const upload = useCallback(
    async (key: string, files: PreparedFiles, done: UploadedIds) => {
      const total = (done.posterId ? 0 : files.cover.size) + (done.mediaId ? 0 : files.video.size);
      const sent = { cover: 0, video: 0 };
      const report = () => total > 0 && dispatch({ type: 'uploadProgress', key, fraction: (sent.cover + sent.video) / total });
      const jobs: Promise<void>[] = [];
      if (!done.posterId) {
        jobs.push(api.media.upload(files.cover, 'post', (f) => ((sent.cover = f * files.cover.size), report()))
          .then((r) => dispatch({ type: 'coverUploaded', key, posterId: r.mediaId })));
      }
      if (!done.mediaId) {
        jobs.push(api.media.upload(files.video, 'post', (f) => ((sent.video = f * files.video.size), report()))
          .then((r) => dispatch({ type: 'videoUploaded', key, mediaId: r.mediaId })));
      }
      const failure = (await Promise.allSettled(jobs)).find((r) => r.status === 'rejected');
      if (failure) dispatch({ type: 'failed', key, message: uploadError(failure.reason) });
    },
    [api],
  );

  const start = useCallback(
    async (key: string, file: File) => {
      let files: PreparedFiles;
      try {
        const prepared = await prepareVideo(file, (fraction) => dispatch({ type: 'prepareProgress', key, fraction }));
        const cover = await videoCover(prepared.blob);
        files = { video: prepared.blob, cover, durationSec: prepared.durationSec };
      } catch (err) {
        dispatch({ type: 'failed', key, message: err instanceof VideoError ? err.message : "Couldn't open that video. Try another one." });
        return;
      }
      if (current.current !== key) return; // removed or replaced while preparing
      files.coverUrl = objectUrl(files.cover);
      coverUrl.current = files.coverUrl;
      dispatch({ type: 'prepared', key, files });
      await upload(key, files, {});
    },
    [upload],
  );

  const pick = useCallback(
    (file: File) => {
      forget();
      const key = `video${nextKey.current++}`;
      current.current = key;
      dispatch({ type: 'picked', key });
      void start(key, file);
    },
    [forget, start],
  );

  const remove = useCallback(() => {
    forget();
    dispatch({ type: 'removed' });
  }, [forget]);

  const retry = useCallback(() => {
    if (!canRetryVideo(video)) return;
    dispatch({ type: 'retried', key: video.key });
    void upload(video.key, video.files, video.done);
  }, [video, upload]);

  const gate = useMemo(() => videoGate(video), [video]);
  return { video, gate, pick, remove, retry };
}
