import express from 'express';
import type { Context } from 'aws-lambda';
import { describe, expect, it } from 'vitest';
import { toLambdaHandler } from './lambda';
import { KABIR, PUBLIC_ORIGIN, createHarness } from './testing/harness';

const SECRET = 'from-cloudfront';

/** What CloudFront → Lambda function URL sends (payload format 2.0). */
function urlEvent(method: string, path: string, headers: Record<string, string> = {}, body?: string, cookies?: string[]) {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    ...(cookies ? { cookies } : {}),
    headers: { host: 'abc.lambda-url.ap-south-1.on.aws', ...headers },
    requestContext: {
      accountId: 'anonymous',
      apiId: 'abc',
      domainName: 'abc.lambda-url.ap-south-1.on.aws',
      domainPrefix: 'abc',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '130.176.0.1', userAgent: 'Amazon CloudFront' },
      requestId: 'req-1',
      routeKey: '$default',
      stage: '$default',
      time: '01/Dec/2026:10:00:00 +0000',
      timeEpoch: 1_796_119_200_000,
    },
    ...(body === undefined ? {} : { body }),
    isBase64Encoded: false,
  };
}

type Result = { statusCode: number; headers?: Record<string, string>; cookies?: string[]; body: string; isBase64Encoded: boolean };
const invoke = (handler: ReturnType<typeof toLambdaHandler>, event: unknown) =>
  handler(event, {} as Context, () => undefined) as Promise<Result>;

describe('Lambda entry', () => {
  it('runs the real app: JSON in and out, the CloudFront secret checked', async () => {
    const h = await createHarness({ originVerifySecret: SECRET });
    const handler = toLambdaHandler(h.app);

    const blocked = await invoke(handler, urlEvent('GET', '/api/health'));
    expect(blocked.statusCode).toBe(403);

    const ok = await invoke(handler, urlEvent('GET', '/api/health', { 'x-origin-verify': SECRET }));
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({ ok: true });

    const created = await invoke(handler, urlEvent('POST', '/api/feed/posts', {
      'x-origin-verify': SECRET, 'x-dev-user': KABIR, origin: PUBLIC_ORIGIN, 'content-type': 'application/json',
    }, JSON.stringify({ flair: 'food', text: 'Through Lambda', anonymous: true })));
    expect(created.statusCode).toBe(201);
    expect(JSON.parse(created.body)).toMatchObject({ text: 'Through Lambda' });
    h.close();
  });

  it('passes cookies both ways and sends images base64-encoded', async () => {
    const app = express();
    app.get('/cookie', (req, res) => {
      res.cookie('a', '1', { httpOnly: true }).cookie('b', '2').json({ got: req.headers.cookie ?? null });
    });
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    app.get('/photo', (_req, res) => {
      res.type('image/jpeg').send(jpeg);
    });
    const handler = toLambdaHandler(app);

    const cookie = await invoke(handler, urlEvent('GET', '/cookie', {}, undefined, ['sid=xyz', 'x=1']));
    expect(JSON.parse(cookie.body)).toEqual({ got: 'sid=xyz; x=1' });
    expect(cookie.cookies).toEqual(['a=1; Path=/; HttpOnly', 'b=2; Path=/']);

    const photo = await invoke(handler, urlEvent('GET', '/photo'));
    expect(photo.isBase64Encoded).toBe(true);
    expect(Buffer.from(photo.body, 'base64')).toEqual(jpeg);
  });
});
