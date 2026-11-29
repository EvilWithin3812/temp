import type { z } from 'zod';

/**
 * Result of checking a create-sheet draft. Either the validated API input, or the one thing
 * still missing, phrased as the primary button's label ("Add a destination").
 */
export type DraftCheck<T> = { ok: true; input: T } | { ok: false; missing: string };

export const missing = (label: string): DraftCheck<never> => ({ ok: false, missing: label });

/**
 * Final guard: the sheet's own checks name what's missing in plain words; the shared Zod schema
 * still has the last say so nothing invalid reaches the API.
 */
export function validated<T>(schema: z.ZodType<T>, input: unknown): DraftCheck<T> {
  const parsed = schema.safeParse(input);
  return parsed.success ? { ok: true, input: parsed.data } : missing('Check the details');
}
