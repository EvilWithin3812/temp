import {
  CHAT_KEEP_AFTER_ITEM_MS,
  isLostItemVisible,
  LOST_ITEM_MAX_AGE_MS,
  RESOLVED_LOST_ITEM_VISIBLE_MS,
  type CreateLostItemInput,
  type LostItem,
  type PublicAuthor,
} from '@circle/shared';
import type { Clock } from '../../clock';
import type { LinkPreview } from '../../http/sharePage';
import type { UnitOfWork } from '../../db/transaction';
import { AppError } from '../../http/errors';
import { namedAuthor, type AccountsService } from '../accounts';
import type { Viewer } from '../auth';
import type { DmDirectory, LostItemSubjects } from '../chat';
import { statusAt, transitionLostItem } from './itemState';
import type { MediaAttacher } from '../media';
import type { NotificationSender } from '../notifications';
import type { LostFoundRepository } from './repository';
import type { LostItemRecord } from './types';
import type { StatsCounter } from '../stats';

/** Clock skew allowed on "when" (a phone a few minutes ahead still posts "today"). */
const FUTURE_SLACK_MS = 10 * 60 * 1000;

/**
 * Lost & Found (docs/TECH.md → Lost & Found API). Owned by the lostfound module.
 * - Anyone signed in can post a lost or found item, anonymously or with their enrollment number
 *   (staff and faculty: always anonymous). Optional photo: uploaded through the media module
 *   (purpose `lost`, metadata stripped there) and attached with the new item, all or nothing.
 * - "This is mine" / "I found it" opens a private DM with the poster (one per item and replier).
 *   A found item's check question must be answered; the answer is the DM's first message.
 * - A new DM rings the poster's bell (`lost_claim`: "Someone says this is theirs" / "Someone found
 *   your item", naming the item, never the replier) through `NotificationSender`, never failing it.
 * - The poster marks it resolved; it then shows for 3 days. Open items expire after 30 days.
 * Satisfies chat's `LostItemSubjects` port.
 */
export interface LostFoundService extends LostItemSubjects {
  /** Visible items (`isLostItemVisible`), newest first. */
  list(viewer: Viewer): Promise<LostItem[]>;
  /** 404 if unknown, or hidden and neither mine nor one I've messaged about. */
  get(viewer: Viewer, itemId: string): Promise<LostItem>;
  /**
   * With `photoIds`, the item and its photo are created together: a photo that can't be used
   * (see MediaAttacher.attach) is a 400 and no item is created.
   */
  create(viewer: Viewer, input: CreateLostItemInput): Promise<LostItem>;
  /** Poster only (403); `open → resolved` (409 otherwise). */
  resolve(viewer: Viewer, itemId: string): Promise<LostItem>;
  /**
   * Get-or-create the viewer's DM with the poster. 404 unknown, 403 own item, 409 not open
   * (unless the DM exists), 400 when the check question isn't answered.
   */
  contact(viewer: Viewer, itemId: string, answer?: string): Promise<{ conversationId: string }>;
  /**
   * What a shared link may show (decision 43): an open item's kind, what and where. Never the poster,
   * never the photo (it could be an ID card or a phone) and never the check question. Null once closed.
   */
  linkPreview(itemId: string): Promise<LinkPreview | null>;
  /**
   * Of `itemIds`, those whose chats are due to be erased at `at` (decision 45): resolved, or
   * expired (LOST_ITEM_MAX_AGE_MS after posting), more than 3 days ago.
   */
  chatsDueAmong(itemIds: readonly string[], at: Date): Promise<string[]>;
}

export interface LostFoundServiceDeps {
  repo: LostFoundRepository;
  accounts: Pick<AccountsService, 'getPublicProfiles'>;
  dms: DmDirectory;
  /** Attaches and shows item photos (`lost` purpose). */
  media: MediaAttacher;
  /** Makes an item and its photo one all-or-nothing write. */
  transaction: UnitOfWork;
  /** Admin page counters: posts, returned to owner, Lost & Found opened. */
  stats: StatsCounter;
  /** The bell: someone claims or found my item. */
  notifications: NotificationSender;
  now: Clock;
}

const ANONYMOUS: PublicAuthor = { kind: 'anonymous' };

export function createLostFoundService({
  repo,
  accounts,
  dms,
  media,
  transaction,
  stats,
  notifications,
  now,
}: LostFoundServiceDeps): LostFoundService {
  async function toItems(viewer: Viewer, rows: LostItemRecord[]): Promise<LostItem[]> {
    const at = now();
    // Anonymous posters are never looked up, so nothing about them can leak into a response.
    const named = rows.filter((r) => !r.anonymous).map((r) => r.posterAuthorId);
    const [profiles, myDms, photoUrls] = await Promise.all([
      named.length > 0 ? accounts.getPublicProfiles(named) : Promise.resolve(new Map()),
      dms.idsStartedBy(viewer.authorId, 'lost'),
      media.urlsFor('lost', rows.map((r) => r.id)),
    ]);
    return rows.map((r) => {
      const named = r.anonymous ? null : namedAuthor(profiles.get(r.posterAuthorId));
      const item: LostItem = {
        id: r.id,
        kind: r.kind,
        what: r.what,
        where: r.place,
        when: r.happenedAt.toISOString(),
        photoUrls: photoUrls.get(r.id) ?? [],
        author: named ?? ANONYMOUS,
        status: statusAt(r, at),
        createdAt: r.createdAt.toISOString(),
        isMine: r.posterAuthorId === viewer.authorId,
        conversationId: myDms.get(r.id) ?? null,
      };
      if (r.checkQuestion !== null) item.checkQuestion = r.checkQuestion;
      if (r.resolvedAt) item.resolvedAt = r.resolvedAt.toISOString();
      return item;
    });
  }

  async function toItem(viewer: Viewer, row: LostItemRecord): Promise<LostItem> {
    const [item] = await toItems(viewer, [row]);
    if (!item) throw new Error('Lost item mapping returned nothing');
    return item;
  }

  async function mustFind(itemId: string): Promise<LostItemRecord> {
    const row = await repo.findById(itemId);
    if (!row) throw new AppError('not_found', 'Post not found');
    return row;
  }

  return {
    async list(viewer) {
      const at = now();
      const rows = await repo.listBrowsable(
        new Date(at.getTime() - LOST_ITEM_MAX_AGE_MS),
        new Date(at.getTime() - RESOLVED_LOST_ITEM_VISIBLE_MS),
      );
      const items = (await toItems(viewer, rows)).filter((i) => isLostItemVisible(i, at));
      await stats.count('open.lost');
      return items;
    },

    async get(viewer, itemId) {
      const item = await toItem(viewer, await mustFind(itemId));
      if (!isLostItemVisible(item, now()) && !item.isMine && !item.conversationId) {
        throw new AppError('not_found', 'Post not found');
      }
      return item;
    },

    async create(viewer, input) {
      const at = now();
      const happenedAt = new Date(input.when);
      if (happenedAt.getTime() > at.getTime() + FUTURE_SLACK_MS) {
        throw new AppError('invalid', "when: can't be in the future");
      }
      const question = input.kind === 'found' ? input.checkQuestion?.trim() : undefined;
      const { photoIds } = input;
      // All or nothing: a photo that can't be used rolls the item back too (no half-made post to retry into a duplicate).
      const row = await transaction.run(async () => {
        const inserted = await repo.insert({
          posterAuthorId: viewer.authorId,
          kind: input.kind,
          what: input.what,
          place: input.where,
          happenedAt,
          checkQuestion: question ? question : null,
          // Staff and faculty have no enrollment number to show, so they always post anonymously.
          anonymous: input.anonymous || viewer.enrollment === null,
          createdAt: at,
        });
        if (photoIds?.length) await media.attach(viewer.authorId, { purpose: 'lost', id: inserted.id }, photoIds);
        return inserted;
      });
      await stats.count('lost.created');
      return toItem(viewer, row);
    },

    async resolve(viewer, itemId) {
      const row = await mustFind(itemId);
      if (row.posterAuthorId !== viewer.authorId) throw new AppError('forbidden', 'Only the poster can close this post');
      transitionLostItem(statusAt(row, now()), 'resolved');
      const updated = await repo.resolve(itemId, now());
      if (!updated) throw new AppError('conflict', 'This post changed meanwhile; refresh and try again');
      await stats.count('lost.resolved');
      return toItem(viewer, updated);
    },

    async contact(viewer, itemId, answer) {
      const row = await mustFind(itemId);
      if (row.posterAuthorId === viewer.authorId) throw new AppError('forbidden', "You can't message yourself about your own post");
      const subject = { kind: 'lost', id: itemId } as const;
      const existing = await dms.findFor({ subject, starterAuthorId: viewer.authorId, ownerAuthorId: row.posterAuthorId });
      if (existing) return { conversationId: existing };
      if (statusAt(row, now()) !== 'open') throw new AppError('conflict', 'This post is closed');
      const reply = answer?.trim();
      if (row.checkQuestion !== null && !reply) throw new AppError('invalid', 'Answer the check question first');
      const dm = await dms.openFor({
        subject,
        starterAuthorId: viewer.authorId,
        ownerAuthorId: row.posterAuthorId,
        firstMessage: reply ? (row.checkQuestion ? `Check answer: ${reply}` : reply) : undefined,
      });
      await notifications.conversationEvent({
        kind: 'lost_claim',
        recipientAuthorId: row.posterAuthorId,
        actorAuthorId: viewer.authorId,
        about: async () => ({ conversationId: dm.conversationId, subject: { kind: 'lost', itemKind: row.kind, what: row.what } }),
      });
      return dm;
    },

    async chatsDueAmong(itemIds, at) {
      const cutoff = at.getTime() - CHAT_KEEP_AFTER_ITEM_MS;
      return repo.endedAmong(itemIds, new Date(cutoff), new Date(cutoff - LOST_ITEM_MAX_AGE_MS));
    },

    async linkPreview(itemId) {
      const r = await repo.findById(itemId);
      if (!r || statusAt(r, now()) !== 'open') return null;
      const title = `${r.kind === 'lost' ? 'Lost' : 'Found'}: ${r.what}`;
      return {
        title,
        description: r.place,
        imageUrl: null,
        card: { chip: 'Lost & Found', text: `${title} · ${r.place}`, colours: { fill: '#F5C4B3', text: '#712B13' } },
      };
    },

    async getSummary(itemId) {
      const r = await repo.findById(itemId);
      if (!r) return null;
      const photoUrl = (await media.urlsFor('lost', [r.id])).get(r.id)?.[0] ?? null;
      return { id: r.id, kind: r.kind, what: r.what, photoUrl, status: statusAt(r, now()), anonymous: r.anonymous };
    },
  };
}
