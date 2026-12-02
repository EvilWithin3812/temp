import { beforeEach, describe, expect, it } from 'vitest';
import { createHarness, KABIR, RIYA, type Harness } from '../../testing/harness';
import { gpsJpeg } from '../../testing/jpeg';
import { describeLegacyMove, moveLegacyLostPhotos, type LegacyLostPhoto, type LegacyLostPhotoSource } from './legacyPhotos';

/** Old photos as the pg source would return them, in memory. */
function fakeSource(photos: (LegacyLostPhoto & { bytes: Buffer | null })[]): LegacyLostPhotoSource {
  return {
    list: async () => photos.map(({ itemId, posterAuthorId, uploadedAt }) => ({ itemId, posterAuthorId, uploadedAt })),
    bytesOf: async (itemId) => photos.find((p) => p.itemId === itemId)?.bytes ?? null,
  };
}

describe('moving old Lost & Found photos into media', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  const postItem = async (as: string) =>
    (
      await h.post('/api/lost/items', as, {
        kind: 'lost',
        what: 'Keys',
        where: 'Mess',
        when: h.clock.now().toISOString(),
        anonymous: true,
      })
    ).body.id as string;
  const authorOf = (enrollment: string) => h.seeded.find((r) => r.enrollment === enrollment)!.authorId;

  it('moves each photo once, skips moved ones on a re-run, and carries on past a bad one', async () => {
    const [good, bad, gone, other] = [await postItem(KABIR), await postItem(KABIR), await postItem(RIYA), await postItem(RIYA)];
    const at = h.clock.now();
    const source = fakeSource([
      { itemId: good, posterAuthorId: authorOf(KABIR), uploadedAt: at, bytes: gpsJpeg() },
      { itemId: bad, posterAuthorId: authorOf(KABIR), uploadedAt: at, bytes: Buffer.from('not a jpeg') },
      { itemId: gone, posterAuthorId: authorOf(RIYA), uploadedAt: at, bytes: null },
      { itemId: other, posterAuthorId: authorOf(RIYA), uploadedAt: at, bytes: gpsJpeg() },
    ]);

    const first = await moveLegacyLostPhotos({ source, media: h.services.media });
    expect(first).toMatchObject({ moved: 2, alreadyMoved: 0 });
    expect(first.failed.map((f) => f.itemId)).toEqual([bad, gone]);
    const urls = await h.services.media.urlsFor('lost', [good, bad, gone, other]);
    expect([...urls.keys()].sort()).toEqual([good, other].sort());
    expect(urls.get(good)![0]).toMatch(/^\/media\/[\w-]+\.jpg$/);
    expect((await h.get(`/api/lost/items/${good}`, RIYA)).body.photoUrls).toEqual(urls.get(good));

    const again = await moveLegacyLostPhotos({ source, media: h.services.media });
    expect(again).toMatchObject({ moved: 0, alreadyMoved: 2 });
    expect(again.failed).toHaveLength(2);
    expect((await h.services.media.urlsFor('lost', [good])).get(good)).toEqual(urls.get(good)); // not a second copy

    // The printed summary names counts and item ids only, never a poster.
    const printed = describeLegacyMove(first);
    expect(printed).toMatch(/^Moved 2, already moved 0, failed 2\./);
    for (const id of h.authorIds) expect(printed).not.toContain(id);
  });
});
