import type { RequestHandler } from 'express';
import type { z } from 'zod';
import { AppError } from './errors';

/**
 * Validates `req.body` and/or `req.query` with shared Zod schemas. Handlers read the parsed
 * values from `res.locals.body` / `res.locals.query`, never the raw request.
 */
export function validate(schemas: { body?: z.ZodType; query?: z.ZodType }): RequestHandler {
  return (req, res, next) => {
    for (const part of ['body', 'query'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const parsed = schema.safeParse(req[part] ?? {});
      if (!parsed.success) return next(new AppError('invalid', `Invalid ${part}.`));
      res.locals[part] = parsed.data;
    }
    next();
  };
}
