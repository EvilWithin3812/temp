import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDev } from '../src/db/devSeed';
import { createHarness, NOW, PUBLIC_ORIGIN, type Harness } from './harness';

/** Buy & Sell end to end on Postgres: identity through circle_identity, content through circle_content. */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ authMode: 'dev' });
});
beforeEach(() => h.reset());
afterAll(() => h.close());

const as = (enrollment: string) => ({ 'X-Dev-User': enrollment, Origin: PUBLIC_ORIGIN });

describe('Postgres repositories', () => {
  it('the dev seed is safe to re-run', async () => {
    expect(await seedDev(h.repos, h.services, () => NOW)).toEqual({ accounts: 6, listings: 6, matches: 4, rides: 4, lostItems: 4, posts: 6 });
    expect(await seedDev(h.repos, h.services, () => NOW)).toEqual({ accounts: 6, listings: 0, matches: 0, rides: 0, lostItems: 0, posts: 0 });
    const { rows } = await h.ownerPool.query(`SELECT count(*)::int AS n FROM identity.accounts WHERE ms_oid LIKE 'dev:%'`);
    expect(rows[0].n).toBe(6);
  });

  it('serves the Buy & Sell flow end to end', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const listings = await h.get('/api/market/listings').set(as('E23BBAU0107'));
    expect(listings.status).toBe(200);
    const keyboard = (listings.body as Array<{ id: string; seller: string }>).find((l) => l.seller === 'E22CSEU0451');
    if (!keyboard) throw new Error('seeded listing missing');

    const open = await h.post(`/api/market/listings/${keyboard.id}/conversation`).set(as('E23BBAU0107'));
    const again = await h.post(`/api/market/listings/${keyboard.id}/conversation`).set(as('E23BBAU0107'));
    expect(again.body.conversationId).toBe(open.body.conversationId);
    const cid = open.body.conversationId as string;

    await h.post(`/api/messages/${cid}/messages`).set(as('E23BBAU0107')).send({ text: 'Hi' }).expect(201);
    const inbox = await h.get('/api/messages').set(as('E22CSEU0451'));
    expect(inbox.body[0]).toMatchObject({
      id: cid,
      unread: 1,
      role: 'seller',
      other: { name: 'Kabir', enrollment: 'E23BBAU0107' },
      lastMessage: { text: 'Hi', mine: false },
    });

    const msgs = await h.get(`/api/messages/${cid}/messages`).set(as('E22CSEU0451'));
    expect(msgs.body).toHaveLength(1);
    const after = await h.get(`/api/messages/${cid}`).set(as('E22CSEU0451'));
    expect(after.body.unread).toBe(0);

    const sold = await h.post(`/api/market/listings/${keyboard.id}/sold`).set(as('E22CSEU0451'));
    expect(sold.body.status).toBe('sold');
    const late = await h.post(`/api/market/listings/${keyboard.id}/conversation`).set(as('E21ECEU0213'));
    expect(late.status).toBe(409);
  });

  it('content rows carry author ids only, and every one maps to an author link', async () => {
    await seedDev(h.repos, h.services, () => NOW);
    const keyboard = (await h.get('/api/market/listings').set(as('E23BBAU0107'))).body.find(
      (l: { seller: string }) => l.seller === 'E22CSEU0451',
    );
    const cid = (await h.post(`/api/market/listings/${keyboard.id}/conversation`).set(as('E23BBAU0107'))).body
      .conversationId as string;
    await h.post(`/api/messages/${cid}/messages`).set(as('E23BBAU0107')).send({ text: 'Hi' }).expect(201);
    await h.get(`/api/messages/${cid}/messages`).set(as('E22CSEU0451')).expect(200);

    const author = async (enrollment: string) =>
      (
        await h.ownerPool.query(
          `SELECT l.author_id, a.id AS account_id FROM identity.accounts a JOIN identity.author_links l ON l.account_id = a.id
           WHERE a.enrollment = $1`,
          [enrollment],
        )
      ).rows[0] as { author_id: string; account_id: string };
    const [kabir, aarav] = [await author('E23BBAU0107'), await author('E22CSEU0451')];

    const q = async (sql: string) => (await h.ownerPool.query(sql)).rows[0];
    expect(await q(`SELECT seller_author_id FROM content.listings WHERE id = '${keyboard.id}'`)).toEqual({
      seller_author_id: aarav.author_id,
    });
    expect(
      await q(`SELECT subject_kind, starter_author_id, owner_author_id FROM content.dm_conversations WHERE subject_kind = 'listing'`),
    ).toEqual({ subject_kind: 'listing', starter_author_id: kabir.author_id, owner_author_id: aarav.author_id });
    expect(
      await q(
        `SELECT m.sender_author_id FROM content.dm_messages m JOIN content.dm_conversations c ON c.id = m.conversation_id
         WHERE c.subject_kind = 'listing'`,
      ),
    ).toEqual({ sender_author_id: kabir.author_id });
    expect(
      await q(
        `SELECT r.author_id FROM content.dm_reads r JOIN content.dm_conversations c ON c.id = r.conversation_id
         WHERE c.subject_kind = 'listing'`,
      ),
    ).toEqual({ author_id: aarav.author_id });

    // No account id anywhere in content, and no column that could hold one.
    const dump = await h.ownerPool.query(
      `SELECT row_to_json(t)::text AS j FROM (
         SELECT * FROM content.listings) t
       UNION ALL SELECT row_to_json(c)::text FROM content.dm_conversations c
       UNION ALL SELECT row_to_json(m)::text FROM content.dm_messages m
       UNION ALL SELECT row_to_json(r)::text FROM content.dm_reads r
       UNION ALL SELECT row_to_json(x)::text FROM content.matches x
       UNION ALL SELECT row_to_json(y)::text FROM content.match_requests y`,
    );
    const all = dump.rows.map((r) => r.j as string).join('\n');
    expect(all).not.toContain(kabir.account_id);
    expect(all).not.toContain(aarav.account_id);
    const columns = await h.ownerPool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'content' AND column_name LIKE '%account%'`,
    );
    expect(columns.rows).toEqual([]);
  });
});
