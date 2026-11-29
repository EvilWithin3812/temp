import { describe, expect, it } from 'vitest';
import { createMockApi } from './index';

describe('mock API privacy', () => {
  it('never returns an email in feed content', async () => {
    const api = createMockApi({ signedIn: true });
    const posts = await api.feed.list({ topic: 'all' });
    expect(JSON.stringify(posts)).not.toMatch(/@bennett\.edu\.in/);
    const replies = await api.feed.replies('p5', 'top');
    expect(JSON.stringify(replies)).not.toMatch(/@/);
  });

  it('labels anonymous repliers per thread and marks the OP', async () => {
    const api = createMockApi({ signedIn: true });
    const replies = await api.feed.replies('p5', 'newest');
    const op = replies.find((r) => r.isOp);
    expect(op?.author).toEqual({ kind: 'anonymous' });
    const labels = replies.flatMap((r) => (r.author.kind === 'anon_label' ? [r.author.label] : []));
    expect(Math.min(...labels)).toBe(1);
  });

  it('shows poll totals only after voting, once', async () => {
    const api = createMockApi({ signedIn: true });
    const before = await api.feed.get('p1');
    expect(before.poll?.status).toBe('not_voted');
    expect(before.poll?.options[0]).not.toHaveProperty('votes');
    const after = await api.feed.vote('p1', 'o2');
    expect(after.poll?.status).toBe('voted');
    await expect(api.feed.vote('p1', 'o1')).rejects.toThrow('already voted');
  });

  it('lists sell items under the enrollment number, never anonymously', async () => {
    const api = createMockApi({ signedIn: true });
    const listing = await api.market.create({ title: 'Lamp', pricePaise: 10000, category: 'Hostel', condition: 'Good', photoLabels: [] });
    expect(listing.seller).toBe('E23BBAU0107');
  });

  it('rejects personal Microsoft accounts', async () => {
    const api = createMockApi();
    if (api.auth.microsoft.kind !== 'simulated') throw new Error('mock sign-in is simulated');
    expect(await api.auth.microsoft.pick('kabir.m@outlook.com')).toEqual({ ok: false, reason: 'personal_account' });
    expect(await api.auth.getPendingDetails()).toBeNull();
  });

  it('keeps a university account pending until its details are confirmed', async () => {
    const api = createMockApi();
    if (api.auth.microsoft.kind !== 'simulated') throw new Error('mock sign-in is simulated');
    await api.auth.microsoft.pick('e23bbau0107@bennett.edu.in');
    expect(await api.auth.getPendingDetails()).toMatchObject({ kind: 'student', enrollment: 'E23BBAU0107' });
    expect(await api.auth.getMe()).toBeNull();
    const me = await api.auth.confirmDetails({ fullName: 'Kabir Malhotra', rideNameStyle: 'first' });
    expect(me.kind).toBe('student');
    expect(await api.auth.getPendingDetails()).toBeNull();
  });

  it('signs out everywhere', async () => {
    const api = createMockApi({ signedIn: true });
    await api.auth.signOutEverywhere();
    expect(await api.auth.getMe()).toBeNull();
  });

  it('fills a ride and moves it to full', async () => {
    const api = createMockApi({ signedIn: true });
    const { ride } = await api.rides.join('ride2');
    expect(ride.status).toBe('full');
    await expect(api.rides.join('ride4')).rejects.toThrow('full');
  });
});
