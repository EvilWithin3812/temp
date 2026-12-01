import type { Me, PendingDetails } from '@circle/shared';
import { createMockApi } from '../api/mock';
import type { PostRow } from '../api/mock/seed';
import type { CircleApi } from '../api';

/** A signed-in staff member: no enrollment number, course or year. */
export const staffMe: Me = {
  kind: 'staff', firstName: 'Asha', fullName: 'Asha Rao', enrollment: null, course: null, year: null,
  maskedEmail: 'a••••••@bennett.edu.in',
  visibility: { photo: true, course: false, year: false, interests: false }, blockedCount: 0,
};

export const staffPending: PendingDetails = { kind: 'staff', fullName: 'Asha Rao', enrollment: null, course: null, year: null };

/** A mock API with some `auth` methods replaced, e.g. to act as the real (redirect) API or as staff. */
export function mockApiWithAuth(auth: Partial<CircleApi['auth']>, options: { signedIn?: boolean } = {}): CircleApi {
  const base = createMockApi({ signedIn: options.signedIn ?? true });
  return { ...base, auth: { ...base.auth, ...auth } };
}

/** `n` extra published posts by someone else (seeded directly, so the 5-an-hour post limit doesn't apply). */
export const fillerPosts = (n: number) => (seeded: PostRow[]): PostRow[] => [
  ...seeded,
  ...Array.from({ length: n }, (_, i): PostRow => ({
    id: `filler${i}`, status: 'published', authorId: 'a_118', anonymous: true, flair: 'meme', text: `Filler post ${i}`,
    createdAt: new Date(Date.now() - i * 1000).toISOString(), upvotes: 0, upvotedByMe: false,
  })),
];
