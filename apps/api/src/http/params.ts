import type { Request } from 'express';
import { z } from 'zod';

/** `:id` route params are database uuids. Anything else is rejected as `invalid`. */
export const idParams = z.object({ id: z.uuid({ message: 'Not a valid id' }) });
export type IdParams = z.infer<typeof idParams>;

/** The `:id` param, after `validate({ params: idParams })` has run on the route. */
export function idOf(req: Request): string {
  return (req.params as unknown as IdParams).id;
}
