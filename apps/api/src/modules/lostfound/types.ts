import type { LostItem } from '@circle/shared';
import type { StoredLostStatus } from './itemState';

/**
 * An item as stored. The poster is a random author id, which never leaves the server. Its photo
 * lives in the media module (`content.lost_photos`), read through `MediaAttacher`.
 */
export interface LostItemRecord {
  id: string;
  posterAuthorId: string;
  kind: LostItem['kind'];
  what: string;
  place: string;
  happenedAt: Date;
  /** Found items only. */
  checkQuestion: string | null;
  anonymous: boolean;
  status: StoredLostStatus;
  createdAt: Date;
  resolvedAt: Date | null;
}

export type NewLostItem = Omit<LostItemRecord, 'id' | 'status' | 'resolvedAt'>;
