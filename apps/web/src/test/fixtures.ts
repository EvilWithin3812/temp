import type { Me, PendingDetails } from '@circle/shared';
import { createMockApi } from '../api/mock';
import type { CircleApi } from '../api';

/** A signed-in staff member: no enrollment number, course or year. */
export const staffMe: Me = {
  kind: 'staff', firstName: 'Asha', fullName: 'Asha Rao', enrollment: null, course: null, year: null,
  maskedEmail: 'a••••••@bennett.edu.in', rideNameStyle: 'first',
  visibility: { photo: true, course: false, year: false, interests: false }, blockedCount: 0,
};

export const staffPending: PendingDetails = { kind: 'staff', fullName: 'Asha Rao', enrollment: null, course: null, year: null };

/** A mock API with some `auth` methods replaced, e.g. to act as the real (redirect) API or as staff. */
export function mockApiWithAuth(auth: Partial<CircleApi['auth']>, options: { signedIn?: boolean } = {}): CircleApi {
  const base = createMockApi({ signedIn: options.signedIn ?? true });
  return { ...base, auth: { ...base.auth, ...auth } };
}
