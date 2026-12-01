import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import { AppError } from './errors';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Production only (the API on Lambda behind CloudFront). CloudFront adds a secret header to every
 * request it forwards; anything without it went around CloudFront and is refused. CloudFront also
 * says who the phone is (`CloudFront-Viewer-Address`, which it overwrites, so it can't be faked),
 * and that becomes the client IP for rate limits.
 */
export function cloudFrontOnly(secret: string): RequestHandler {
  const expected = digest(secret);
  return (req, res, next) => {
    // Hashing first keeps the comparison constant-time whatever the header's length.
    if (!timingSafeEqual(digest(req.get('x-origin-verify') ?? ''), expected)) {
      return next(new AppError('forbidden', 'Not allowed.'));
    }
    const ip = viewerIp(req.get('cloudfront-viewer-address'));
    if (ip) res.locals.clientIp = ip;
    next();
  };
}

/** `198.51.100.10:46532` or `2001:db8::1:46532` → the address without the port. */
export function viewerIp(header: string | undefined): string | null {
  if (!header) return null;
  const cut = header.lastIndexOf(':');
  return cut > 0 ? header.slice(0, cut).replace(/^\[|\]$/g, '') : null;
}

/** The client IP for rate limits: CloudFront's viewer address in production, else Express's. */
export function clientIp(req: { ip?: string | undefined }, res: Response): string {
  const fromCloudFront: unknown = res.locals.clientIp;
  return typeof fromCloudFront === 'string' ? fromCloudFront : (req.ip ?? 'unknown');
}
