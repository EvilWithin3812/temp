import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

type Part = 'body' | 'params' | 'query';

/**
 * Validates parts of the request with shared Zod schemas and puts the parsed values back where
 * handlers read them (`req.body`, `req.params`, `req.query`), so trimming and defaults apply.
 * A failure goes to the central error handler as 400 `invalid`.
 */
export function validate(schemas: Partial<Record<Part, ZodType>>): RequestHandler {
  return (req, _res, next) => {
    for (const part of ['params', 'query', 'body'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const parsed = schema.safeParse(req[part] ?? {});
      if (!parsed.success) return next(parsed.error);
      if (part === 'body') req.body = parsed.data;
      else if (part === 'params') req.params = parsed.data as typeof req.params;
      // Express 5 exposes `req.query` as a getter only, so it is redefined on this request.
      else Object.defineProperty(req, 'query', { value: parsed.data, enumerable: true, configurable: true });
    }
    next();
  };
}
