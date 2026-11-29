import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from './errors';

function isZodError(err: unknown): err is ZodError {
  return err instanceof ZodError || (err instanceof Error && err.name === 'ZodError');
}

/** body-parser errors carry a `type` and an HTTP `status`. */
function bodyParserError(err: unknown): string | null {
  if (typeof err !== 'object' || err === null || !('type' in err)) return null;
  if (err.type === 'entity.parse.failed') return 'Request body is not valid JSON';
  if (err.type === 'entity.too.large') return 'Request body is too large';
  return null;
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError('not_found', 'Not found'));
};

/** The one place that turns errors into responses. Never logs request bodies or identity. */
export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (isZodError(err)) {
    const issue = err.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    res.status(400).json({ error: { code: 'invalid', message: `${where}${issue?.message ?? 'Invalid input'}` } });
    return;
  }
  const bp = bodyParserError(err);
  if (bp) {
    res.status(400).json({ error: { code: 'invalid', message: bp } });
    return;
  }
  // Only the error's own stack/message: no request body, headers or user.
  console.error('Unhandled error:', err instanceof Error ? (err.stack ?? err.message) : String(err));
  res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } });
};
