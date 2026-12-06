import { mediaReady, uploadTicket, type CreatePostInput, type MediaReady } from '@circle/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, PUBLIC_ORIGIN, type Harness } from '../../testing/harness';
import { gpsJpeg } from '../../testing/jpeg';
import { mp4 } from '../../testing/mp4';
import { SHARE_PREVIEW_LIMIT } from './shareRoutes';
import { cardText, escapeHtml, excerpt, GONE_DESCRIPTION, LOGO_CARD_PATH, sharePage, SHARE_CACHE_CONTROL } from './sharePreview';

const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const ENROLLMENT = /[A-Z]\d{2}[A-Z]{3,5}\d{4}/;

/** The content of `<meta property|name="key" content="…">`. */
function meta(html: string, key: string): string | undefined {
  return new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`).exec(html)?.[1];
}

describe('excerpt', () => {
  it('collapses whitespace and keeps short text whole', () => {
    expect(excerpt('  Is the\n\nlibrary   open\ton Sunday?  ')).toBe('Is the library open on Sunday?');
  });

  it('cuts long text at the last word boundary within the limit, with "…"', () => {
    const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
    const out = excerpt(words);
    expect(out.endsWith('…')).toBe(true);
    const body = out.slice(0, -1);
    expect(Array.from(body).length).toBeLessThanOrEqual(100);
    expect(words.startsWith(`${body} `)).toBe(true);
  });

  it('keeps a word that ends exactly at the limit, and cuts one long word mid-way', () => {
    expect(excerpt(`${'a'.repeat(100)} more`)).toBe(`${'a'.repeat(100)}…`);
    expect(excerpt('b'.repeat(150))).toBe(`${'b'.repeat(100)}…`);
    expect(excerpt(`${'c'.repeat(95)} dddddddddd`)).toBe(`${'c'.repeat(95)}…`);
  });

  it('never splits an emoji', () => {
    const out = excerpt('😀'.repeat(120));
    expect(out).toBe(`${'😀'.repeat(100)}…`);
  });

  it('drops trailing commas, colons and full stops before the "…"', () => {
    expect(excerpt(`${'x'.repeat(90)}, then: ${'y'.repeat(20)}`)).toBe(`${'x'.repeat(90)}, then…`);
    expect(excerpt(`${'x'.repeat(90)} Done. ${'y'.repeat(20)}`)).toBe(`${'x'.repeat(90)} Done…`);
  });
});

describe('sharePage', () => {
  const origin = 'https://circle.example';
  const id = '11111111-2222-4333-8444-555555555555';

  it('escapes everything that comes from a post', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    const { html } = sharePage({
      origin,
      postId: id,
      preview: { flair: 'rant', text: `"><script>alert('x')</script> & <img src=x onerror=alert(1)>`, imageUrl: null },
    });
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img');
    expect(meta(html, 'og:description')).toBe(
      '&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &lt;img src=x onerror=alert(1)&gt;',
    );
    // The only script is the redirect.
    expect(html.match(/<script>/g)).toHaveLength(1);
  });

  it('allows only its own redirect script (CSP hash)', () => {
    const { html, csp } = sharePage({ origin, postId: id, preview: null });
    expect(html).toContain(`<script>location.replace("/post/${id}")</script>`);
    expect(csp).toMatch(/^default-src 'none'; script-src 'sha256-[A-Za-z0-9+/]+=*';/);
  });

  it('an invalid id gets the generic card, pointing at the home page', () => {
    const { html } = sharePage({ origin, postId: null, preview: null });
    expect(meta(html, 'og:url')).toBe(`${origin}/`);
    expect(html).not.toContain('http-equiv="refresh"'); // crawlers may follow it and lose the card
    expect(meta(html, 'og:description')).toBe(GONE_DESCRIPTION);
  });
});

describe('GET /p/:postId', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });

  const putFile = (ticket: { uploadUrl: string; headers: Record<string, string> }, body: Buffer) =>
    request(h.app).put(ticket.uploadUrl).set('Origin', PUBLIC_ORIGIN).set('Content-Type', ticket.headers['Content-Type']!).send(body);

  async function upload(as: string, kind: 'photo' | 'video', file: Buffer): Promise<MediaReady> {
    const contentType = kind === 'photo' ? 'image/jpeg' : 'video/mp4';
    const t = uploadTicket.parse((await h.post('/api/media/uploads', as, { kind, contentType, bytes: file.length, purpose: 'post' })).body);
    expect((await putFile(t, file)).status).toBe(200);
    return mediaReady.parse((await h.post(`/api/media/${t.mediaId}/complete`, as)).body);
  }

  async function createPost(as: string, extra: Partial<CreatePostInput> = {}): Promise<string> {
    const res = await h.post('/api/feed/posts', as, { flair: 'question', text: 'Is the library open on Sunday?', anonymous: true, ...extra });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  /** The page, as a crawler fetches it (no cookie, no sign-in). */
  const page = (id: string) => request(h.app).get(`/p/${id}`);

  /** Nothing about who wrote it, and no counts, votes or replies. */
  function expectNothingAboutTheAuthorOrActivity(html: string) {
    for (const secret of [...h.authorIds, ...h.accountIds]) expect(html).not.toContain(secret);
    expect(html).not.toMatch(ENROLLMENT);
    expect(html).not.toMatch(/\bOP\b/);
    expect(html).not.toMatch(/anonymous|upvote|\bvotes?\b|\brepl(y|ies)\b|\bpoll\b/i);
  }

  it('previews a photo post: flair title, text, first photo (absolute), large card, nothing about the author', async () => {
    const first = await upload(KABIR, 'photo', gpsJpeg());
    const second = await upload(KABIR, 'photo', gpsJpeg());
    const id = await createPost(KABIR, { flair: 'confession', text: 'I ate in the library', photoIds: [first.mediaId, second.mediaId] });
    const res = await page(id);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['cache-control']).toBe(SHARE_CACHE_CONTROL);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.headers['content-security-policy']).toMatch(/^default-src 'none'; script-src 'sha256-/);
    expect(res.text).toContain('<title>Confession · Bennett Cirxle</title>');
    expect(meta(res.text, 'og:title')).toBe('Confession · Bennett Cirxle');
    expect(meta(res.text, 'og:description')).toBe('I ate in the library');
    expect(meta(res.text, 'og:image')).toBe(`${PUBLIC_ORIGIN}${first.url}`);
    expect(meta(res.text, 'twitter:card')).toBe('summary_large_image');
    expect(meta(res.text, 'og:site_name')).toBe('Bennett Cirxle');
    expect(meta(res.text, 'og:type')).toBe('article');
    expect(meta(res.text, 'og:url')).toBe(`${PUBLIC_ORIGIN}/p/${id}`);
    expect(meta(res.text, 'robots')).toBe('noindex, nofollow');
    expect(res.text).toContain(`location.replace("/post/${id}")`);
    expect(res.text).not.toContain('http-equiv="refresh"');
    expect(res.text).toContain(`<a href="/post/${id}">Open this post in Cirxle</a>`);
    expect(res.text).not.toContain(second.url);
    expectNothingAboutTheAuthorOrActivity(res.text);
  });

  it('previews a video post with its cover photo, never the video', async () => {
    const video = await upload(KABIR, 'video', mp4());
    const cover = await upload(KABIR, 'photo', gpsJpeg());
    const id = await createPost(KABIR, { flair: 'meme', text: 'Watch this', video: { mediaId: video.mediaId, posterId: cover.mediaId } });
    const res = await page(id);
    expect(meta(res.text, 'og:image')).toBe(`${PUBLIC_ORIGIN}${cover.url}`);
    expect(meta(res.text, 'twitter:card')).toBe('summary_large_image');
    expect(res.text).not.toContain(video.url);
  });

  it('a text-only post gets its own drawn card (absolute, versioned by the text), shown large', async () => {
    const id = await createPost(KABIR, { flair: 'rant' });
    const res = await page(id);
    expect(meta(res.text, 'og:title')).toBe('Rant · Bennett Cirxle');
    expect(meta(res.text, 'og:image')).toMatch(new RegExp(`^${PUBLIC_ORIGIN}/p/${id}/card\\.png\\?v=[0-9a-f]{12}$`));
    expect(meta(res.text, 'twitter:card')).toBe('summary_large_image');
    const other = await page(await createPost(KABIR, { flair: 'rant', text: 'Different words' }));
    expect(meta(other.text, 'og:image')!.split('?v=')[1]).not.toBe(meta(res.text, 'og:image')!.split('?v=')[1]);
  });

  it('a post the card font cannot draw (another script) keeps the logo card', async () => {
    const id = await createPost(KABIR, { text: 'क्या लाइब्रेरी रविवार को खुली है?' });
    const res = await page(id);
    expect(meta(res.text, 'og:image')).toBe(`${PUBLIC_ORIGIN}${LOGO_CARD_PATH}`);
    expect(meta(res.text, 'twitter:card')).toBe('summary');
  });

  it('cuts long text at a word boundary', async () => {
    const text = `${'The mess food today was honestly surprising and good. '.repeat(4)}End`;
    const id = await createPost(KABIR, { text });
    const description = meta((await page(id)).text, 'og:description')!;
    expect(description.endsWith('…')).toBe(true);
    expect(Array.from(description).length).toBeLessThanOrEqual(101);
    expect(text.startsWith(`${description.slice(0, -1)} `)).toBe(true);
  });

  it('a named post shows neither the enrollment number nor anything else about the author', async () => {
    const id = await createPost(KABIR, { anonymous: false });
    expect((await h.get(`/api/feed/posts/${id}`, AARAV)).body.author.name).toBe('Kabir');
    const res = await page(id);
    expect(res.text).not.toContain(KABIR);
    expect(res.text).not.toContain('Kabir');
    expectNothingAboutTheAuthorOrActivity(res.text);
  });

  it('an anonymous post never says "Anonymous"', async () => {
    const id = await createPost(KABIR, { anonymous: true });
    expect((await page(id)).text).not.toMatch(/anonymous/i);
  });

  it('a poll post shows just its text: no options, votes or results', async () => {
    const id = await createPost(KABIR, { flair: 'discussion', text: 'Best canteen?', pollOptions: ['Southern Stories', 'Quench'] });
    const voted = await h.get(`/api/feed/posts/${id}`, AARAV);
    await h.post(`/api/feed/posts/${id}/vote`, AARAV, { optionId: voted.body.poll.options[0].id });
    await h.put(`/api/feed/posts/${id}/upvote`, AARAV);
    await h.post(`/api/feed/posts/${id}/replies`, AARAV, { replyToId: null, text: 'Quench, obviously', anonymous: false });
    const res = await page(id);
    expect(meta(res.text, 'og:description')).toBe('Best canteen?');
    for (const hidden of ['Southern Stories', 'Quench', AARAV]) expect(res.text).not.toContain(hidden);
    expectNothingAboutTheAuthorOrActivity(res.text);
  });

  it('a removed post and an unknown id get the same generic card, with status 200', async () => {
    const id = await createPost(KABIR, { flair: 'confession', text: 'Delete me' });
    expect((await h.delete(`/api/feed/posts/${id}`, KABIR)).status).toBe(204);
    const removed = await page(id);
    const unknown = await page(UNKNOWN);
    for (const res of [removed, unknown]) {
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe(SHARE_CACHE_CONTROL);
      expect(res.text).toContain('<title>Bennett Cirxle</title>');
      expect(meta(res.text, 'og:title')).toBe('Bennett Cirxle');
      expect(meta(res.text, 'og:description')).toBe('This post is no longer available.');
      expect(meta(res.text, 'og:image')).toBe(`${PUBLIC_ORIGIN}/og-card.png`);
      expect(meta(res.text, 'twitter:card')).toBe('summary');
    }
    expect(removed.text).not.toContain('Delete me');
    expect(removed.text).not.toMatch(/confession/i);
    // Identical but for the id the link itself carried.
    expect(removed.text.replaceAll(id, UNKNOWN)).toBe(unknown.text);
  });

  it('an invalid id gets the generic card too (200), and is never echoed', async () => {
    const res = await page('not-a-uuid%3Cscript%3E');
    expect(res.status).toBe(200);
    expect(meta(res.text, 'og:description')).toBe('This post is no longer available.');
    expect(res.text).not.toContain('not-a-uuid');
    expect(res.text).toContain('location.replace("/")');
  });

  it('is public: no sign-in, no cookie, HEAD works', async () => {
    const id = await createPost(KABIR);
    expect((await request(h.app).head(`/p/${id}`)).status).toBe(200);
  });

  it('limits each IP to 120 pages a minute', async () => {
    const id = await createPost(KABIR);
    for (let i = 0; i < SHARE_PREVIEW_LIMIT.max; i++) expect((await page(id)).status).toBe(200);
    const limited = await page(id);
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('60');
    h.clock.advance(60 * 1000);
    expect((await page(id)).status).toBe(200);
  });
});

describe('GET /p/:postId/card.png', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
    return () => h.close();
  });
  const create = async (extra: Partial<CreatePostInput> = {}) =>
    (await h.post('/api/feed/posts', KABIR, { flair: 'question', text: 'Is the library open on Sunday?', anonymous: false, ...extra })).body.id as string;
  /** Width and height from a PNG's header. */
  const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

  it('draws the post as a 1200 × 630 PNG, cached like the page, with no sign-in', async () => {
    const id = await create();
    const res = await request(h.app).get(`/p/${id}/card.png?v=x`).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe(SHARE_CACHE_CONTROL);
    expect(size(res.body as Buffer)).toEqual([1200, 630]);
  }, 20_000);

  it('an emoji or a very long post still draws', async () => {
    for (const text of ['Free pizza at the mess 🍕🍕 right now!', `${'Long post words '.repeat(28)}end`]) {
      const res = await request(h.app).get(`/p/${await create({ text })}/card.png`).buffer(true);
      expect(res.status).toBe(200);
      expect(size(res.body as Buffer)).toEqual([1200, 630]);
    }
  }, 20_000);

  it('a removed, unknown or invalid post goes to the logo card, saying nothing about it', async () => {
    const id = await create();
    await h.delete(`/api/feed/posts/${id}`, KABIR);
    for (const path of [`/p/${id}/card.png`, `/p/${UNKNOWN}/card.png`, '/p/not-a-uuid/card.png']) {
      const res = await request(h.app).get(path);
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(LOGO_CARD_PATH);
    }
  });

  it('what gets drawn never includes the author', () => {
    // The card is drawn from the post's flair and text only (cardText); a named post's author is not an input.
    expect(cardText('Hi from 🙂 me')).toBe('Hi from me');
    expect(cardText('नमस्ते')).toBeNull();
    expect(cardText('🍕')).toBeNull();
  });
});

