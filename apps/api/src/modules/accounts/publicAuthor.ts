import type { PublicAuthor } from '@circle/shared';
import type { PublicProfile } from './types';

/**
 * How a named author appears on posts, replies and Lost & Found (docs/PRODUCT.md → Privacy): a
 * verified student by first name, plus course and year only when they allow each. Null for anyone
 * without an enrollment number (staff and faculty always appear anonymous). Never the enrollment
 * number itself: it is half the sign-in email (only Buy & Sell shows it).
 */
export function namedAuthor(p: PublicProfile | undefined): PublicAuthor | null {
  if (!p?.enrollment) return null;
  return {
    kind: 'named',
    name: p.name,
    ...(p.course ? { course: p.course } : {}),
    ...(p.year ? { year: p.year } : {}),
  };
}
