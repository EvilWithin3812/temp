import type { LostItem } from '@circle/shared';
import type { StoredLostStatus } from './itemState';

/** An item as stored. The poster is a random author id, which never leaves the server. */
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
  hasPhoto: boolean;
}

export type NewLostItem = Omit<LostItemRecord, 'id' | 'status' | 'resolvedAt' | 'hasPhoto'>;
