import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { MediaPurpose } from '@circle/shared';
import { ApiError, useApi } from '../../api';
import { PhotoError, shrinkPhoto } from '../../lib/shrinkPhoto';
import { canRetry, photoGate, photoUploadsReducer, type PhotoGate, type PhotoUpload } from './photoUploads';

export interface PhotoUploads {
  items: PhotoUpload[];
  /** Ready to attach (ids in order), or what's still in the way. */
  gate: PhotoGate;
  /** Room for at least one more photo. */
  canAdd: boolean;
  /** Adds picked files (beyond `max` are ignored); each one shrinks, then uploads right away. */
  add(files: File[]): void;
  remove(key: string): void;
  retry(key: string): void;
  clear(): void;
}

/** A thumbnail URL, where the browser has object URLs (jsdom has none). */
const objectUrl = (blob: Blob): string | undefined =>
  typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : undefined;
const revoke = (url: string | undefined) => {
  if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
};

/**
 * Photos for one post or listing. Runs each photo through `photoUploads.ts` (shrinking →
 * uploading → ready | failed) and owns the thumbnails' object URLs (revoked on remove and unmount).
 */
export function usePhotoUploads(purpose: MediaPurpose, max: number): PhotoUploads {
  const api = useApi();
  const [items, dispatch] = useReducer(photoUploadsReducer, []);
  const nextKey = useRef(0);
  /** Photos still in the list, with their thumbnail URL once shrunk. */
  const live = useRef(new Map<string, string | undefined>());

  useEffect(() => {
    const previews = live.current;
    return () => {
      previews.forEach(revoke);
      previews.clear();
    };
  }, []);

  const upload = useCallback(
    async (key: string, blob: Blob) => {
      try {
        const ready = await api.media.upload(blob, purpose, (fraction) => dispatch({ type: 'progress', key, fraction }));
        dispatch({ type: 'uploaded', key, mediaId: ready.mediaId });
      } catch (err) {
        dispatch({ type: 'failed', key, message: err instanceof ApiError ? err.message : "Couldn't upload. Try again." });
      }
    },
    [api, purpose],
  );

  const start = useCallback(
    async (key: string, file: File) => {
      let blob: Blob;
      try {
        blob = await shrinkPhoto(file);
      } catch (err) {
        dispatch({ type: 'failed', key, message: err instanceof PhotoError ? err.message : "Couldn't open that photo." });
        return;
      }
      if (!live.current.has(key)) return; // removed while shrinking
      const preview = objectUrl(blob);
      live.current.set(key, preview);
      dispatch({ type: 'shrunk', key, blob, preview });
      await upload(key, blob);
    },
    [upload],
  );

  const add = useCallback(
    (files: File[]) => {
      for (const file of files.slice(0, Math.max(0, max - live.current.size))) {
        const key = `photo${nextKey.current++}`;
        live.current.set(key, undefined);
        dispatch({ type: 'added', key });
        void start(key, file);
      }
    },
    [max, start],
  );

  const remove = useCallback((key: string) => {
    revoke(live.current.get(key));
    live.current.delete(key);
    dispatch({ type: 'removed', key });
  }, []);

  const clear = useCallback(() => {
    live.current.forEach(revoke);
    live.current.clear();
    dispatch({ type: 'cleared' });
  }, []);

  const retry = useCallback(
    (key: string) => {
      const item = items.find((p) => p.key === key);
      if (!item || !canRetry(item)) return;
      dispatch({ type: 'retried', key });
      void upload(key, item.blob);
    },
    [items, upload],
  );

  const gate = useMemo(() => photoGate(items), [items]);
  return { items, gate, canAdd: items.length < max, add, remove, retry, clear };
}
