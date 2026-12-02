import { authSession, me } from '@circle/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AARAV, createHarness, KABIR, type Harness } from '../../testing/harness';

const VISIBILITY = '/api/me/visibility';

/** You → "Plan members see" (course, year, interests), stored on the account (accounts module). */
describe('PUT /api/me/visibility', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });
  afterEach(() => h.close());

  const sessionMe = async (as: string) => {
    const s = authSession.parse((await h.get('/api/auth/session', as)).body);
    if (s.status !== 'active') throw new Error('not signed in');
    return s.me;
  };

  it('changes only the given switches, returns the updated Me, and the session returns it from then on', async () => {
    const before = await sessionMe(KABIR);
    expect(before.visibility).toEqual({ course: true, year: true, interests: false });

    const res = await h.put(VISIBILITY, KABIR, { course: false });
    expect(res.status).toBe(200);
    expect(me.parse(res.body)).toEqual({ ...before, visibility: { course: false, year: true, interests: false } });
    expect((await h.put(VISIBILITY, KABIR, { interests: true })).body.visibility).toEqual({ course: false, year: true, interests: true });
    expect((await sessionMe(KABIR)).visibility).toEqual({ course: false, year: true, interests: true });
    expect((await sessionMe(AARAV)).visibility).toEqual({ course: true, year: true, interests: false }); // only mine
  });

  it('validates the body and needs sign-in', async () => {
    expect((await h.put(VISIBILITY, KABIR, { year: 'no' })).status).toBe(400);
    expect((await h.put(VISIBILITY, KABIR, { photo: false })).body.visibility).toEqual({ course: true, year: true, interests: false });
    expect((await h.put(VISIBILITY, undefined, { year: false })).status).toBe(401);
  });

  it('limits changes per account', async () => {
    for (let i = 0; i < 60; i++) expect((await h.put(VISIBILITY, KABIR, { year: i % 2 === 0 })).status).toBe(200);
    expect((await h.put(VISIBILITY, KABIR, { year: true })).status).toBe(429);
    expect((await h.put(VISIBILITY, AARAV, { year: true })).status).toBe(200);
  });
});
