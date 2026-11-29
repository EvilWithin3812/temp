import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

/**
 * Validates `req.body` or `req.params` with a Zod schema and replaces it with the parsed value
 * (so trimming/defaults apply). Failures go to the central error handler as `invalid`.
 */
export function validate(schema: ZodType, where: 'body' | 'params' = 'body'): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(where === 'body' ? req.body : req.params);
    if (!result.success) return next(result.error);
    if (where === 'body') req.body = result.data;
    else req.params = result.data as typeof req.params;
    next();
  };
}
