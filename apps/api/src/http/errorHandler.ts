import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { Logger } from '../log';
import { AppError } from './errors';

/** body-parser errors carry a `type`. */
function bodyParserType(err: unknown): unknown {
  return typeof err === 'object' && err !== null && 'type' in err ? err.type : undefined;
}

/** The error every unknown address answers with (and anything that must look like one, e.g. `/api/admin` for non-admins). */
export const notFoundError = () => new AppError('not_found', 'Not found.');

export const notFound: RequestHandler = (_req, _res, next) => next(notFoundError());

/**
 * The one place errors become responses: `{ error: { code, message } }`. Internals never leak,
 * and nothing from the request (body, headers, user) is logged.
 */
export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err: unknown, _req, res, _next) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    if (err instanceof ZodError) {
      // Zod messages describe the rule broken, never the value sent.
      const issue = err.issues[0];
      const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      res.status(400).json({ error: { code: 'invalid', message: `${where}${issue?.message ?? 'Invalid input'}` } });
      return;
    }
    const type = bodyParserType(err);
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'invalid', message: 'Malformed JSON.' } });
      return;
    }
    if (type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'too_large', message: 'Request body is too large.' } });
      return;
    }
    const e = err as Error | undefined;
    log.error({ errType: e?.name, errMessage: e?.message, stack: e?.stack }, 'unhandled error');
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong.' } });
  };
}
