import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from '../log';
import { AppError } from './errors';

/** The one place errors become responses: `{ error: { code, message } }`. Internals never leak. */
export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    // Malformed JSON bodies from express.json().
    if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
      res.status(400).json({ error: { code: 'invalid', message: 'Malformed JSON.' } });
      return;
    }
    // Bodies over the express.json() limit.
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'too_large', message: 'Request body is too large.' } });
      return;
    }
    log.error({ errType: err?.name, errMessage: err?.message, stack: err?.stack }, 'unhandled error');
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong.' } });
  };
}

export const notFound: RequestHandler = (_req, _res, next) => next(new AppError('not_found', 'Not found.'));
