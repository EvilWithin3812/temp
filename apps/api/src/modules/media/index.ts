// Public interface of the media module. Other modules import from here only.
export type { MediaService } from './service';
export type { MediaRepository } from './repository';
export type { AttachedMedia, MediaAttacher, MediaKind, MediaOwner } from './types';
export type { ObjectStore } from './objectStore';
export type { DevObjectStore } from './devObjectStore';
export { createMediaService } from './service';
export { createMemoryMediaRepository } from './memoryRepository';
export { createPgMediaRepository } from './pgRepository';
export { createDiskObjectStore, createMemoryObjectStore } from './devObjectStore';
export { createMediaStorage } from './storage';
export { localMediaFiles, localUploadRouter, mediaRouter } from './routes';
export { jpegDimensions, stripJpegMetadata } from './jpeg';
export { inspectMp4 } from './mp4';
export { MEDIA_TRANSITIONS, canTransitionMedia, transitionMedia } from './mediaState';
