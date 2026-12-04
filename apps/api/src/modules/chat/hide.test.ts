import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, listingInput, MEERA, rideInput, RIYA, type Harness } from '../../testing/harness';

/** Delete a chat for me (decision 44). */
let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(() => h.close());

const ids = async (as: string) => ((await h.get('/api/messages', as)).body as Array<{ id: string; unread: number }>).map((c) => c.id);
const unreadOf = async (as: string, id: string) =>
  ((await h.get('/api/messages', as)).body as Array<{ id: string; unread: number }>).find((c) => c.id === id)?.unread;

async function listingDm(): Promise<string> {
  const listing = (await h.post('/api/market/listings', AARAV, listingInput())).body as { id: string };
  const cid = (await h.post(`/api/market/listings/${listing.id}/conversation`, KABIR)).body.conversationId as string;
  await h.post(`/api/messages/${cid}/messages`, KABIR, { text: 'Is it available?' });
  return cid;
}

describe('delete a chat for me', () => {
  it('leaves my list only; the other person keeps it, and it counts as read', async () => {
    const cid = await listingDm();
    expect(await unreadOf(AARAV, cid)).toBe(1);
    expect((await h.delete(`/api/messages/${cid}`, AARAV)).status).toBe(204);
    expect(await ids(AARAV)).not.toContain(cid);
    expect(await ids(KABIR)).toContain(cid);
    // Opening it directly still works (it's only gone from my list).
    expect((await h.get(`/api/messages/${cid}`, AARAV)).status).toBe(200);
  });

  it('comes back when the other person writes again (not when I do), with just that as new', async () => {
    const cid = await listingDm();
    await h.delete(`/api/messages/${cid}`, AARAV);
    expect(await ids(AARAV)).not.toContain(cid);
    await h.post(`/api/messages/${cid}/messages`, KABIR, { text: 'Still there?' });
    expect(await ids(AARAV)).toContain(cid);
    expect(await unreadOf(AARAV, cid)).toBe(1);

    await h.delete(`/api/messages/${cid}`, KABIR);
    await h.post(`/api/messages/${cid}/messages`, KABIR, { text: 'my own message' });
    expect(await ids(KABIR)).not.toContain(cid);
  });

  it('Undo brings it back', async () => {
    const cid = await listingDm();
    await h.delete(`/api/messages/${cid}`, AARAV);
    expect((await h.post(`/api/messages/${cid}/restore`, AARAV)).status).toBe(204);
    expect(await ids(AARAV)).toContain(cid);
  });

  it('Undo brings back its unread messages; deleting marks its bell item read', async () => {
    const cid = await listingDm();
    const bellUnread = async () =>
      ((await h.get('/api/notifications', AARAV)).body as Array<{ href: string; read: boolean }>).filter((n) => n.href.includes(cid) && !n.read).length;
    expect(await bellUnread()).toBe(1);
    await h.delete(`/api/messages/${cid}`, AARAV);
    expect(await bellUnread()).toBe(0);
    await h.post(`/api/messages/${cid}/restore`, AARAV);
    expect(await unreadOf(AARAV, cid)).toBe(1);
  });

  it('a new seat request brings a deleted chat back for the host (nobody is silently ignored)', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string };
    const cid = (await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId as string;
    const requestId = (await h.get(`/api/messages/${cid}`, KABIR)).body.subject.request.id as string;
    await h.post(`/api/rides/requests/${requestId}/decline`, KABIR);
    await h.delete(`/api/messages/${cid}`, KABIR);
    expect(await ids(KABIR)).not.toContain(cid);
    expect((await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId).toBe(cid);
    expect(await ids(KABIR)).toContain(cid);
  });

  it("someone else's chat is not found", async () => {
    const cid = await listingDm();
    expect((await h.delete(`/api/messages/${cid}`, MEERA)).status).toBe(404);
    expect((await h.post(`/api/messages/${cid}/restore`, MEERA)).status).toBe(404);
  });

  it('a seat request waiting for my answer cannot be deleted until I answer it', async () => {
    const ride = (await h.post('/api/rides', KABIR, rideInput(h))).body as { id: string };
    const cid = (await h.post(`/api/rides/${ride.id}/requests`, RIYA)).body.conversationId as string;
    const res = await h.delete(`/api/messages/${cid}`, KABIR);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Accept or decline the request first.');
    // The rider who asked can tidy it away; so can the host once they've answered.
    expect((await h.delete(`/api/messages/${cid}`, RIYA)).status).toBe(204);
    const requestId = (await h.get(`/api/messages/${cid}`, KABIR)).body.subject.request.id as string;
    await h.post(`/api/rides/requests/${requestId}/decline`, KABIR);
    expect((await h.delete(`/api/messages/${cid}`, KABIR)).status).toBe(204);
  });
});
