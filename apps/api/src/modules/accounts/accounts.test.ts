import { describe, expect, it } from 'vitest';
import { createLogger } from '../../log';
import { createMemoryStatsRepository, createStatsCounter } from '../stats';
import { createAccountsService } from './service';
import { createMemoryAccountsRepository } from './memoryRepository';
import { createPeopleReport } from './peopleReport';

/** The interface content modules and the dev login use, on the in-memory repository. */
function setup(nowMs = Date.parse('2026-11-15T10:00:00Z')) {
  const revoked: string[] = [];
  const clock = { ms: nowMs };
  const now = () => new Date(clock.ms);
  const repo = createMemoryAccountsRepository(now);
  const statsRepo = createMemoryStatsRepository();
  const accounts = createAccountsService({
    repo,
    now,
    onRevoked: async (id) => {
      revoked.push(id);
    },
    stats: createStatsCounter({ repo: statsRepo, now, log: createLogger('silent'), strict: true }),
  });
  return { accounts, revoked, repo, statsRepo, clock };
}

const student = { oid: 'oid-1', email: 'e23cseu2281@bennett.edu.in', name: 'Ansh Kumar Sonkar' };
const staff = { oid: 'oid-2', email: 'rahul.sharma@bennett.edu.in', name: 'Rahul Sharma' };

async function active(accounts: ReturnType<typeof setup>['accounts'], profile: typeof student) {
  const a = await accounts.findOrCreate(profile);
  await accounts.confirmDetails(a.id, { fullName: 'Typed' });
  return accounts.toRef((await accounts.getById(a.id))!)!;
}

describe('accounts interface', () => {
  it('findByEnrollment returns only active accounts, as a viewer with an author id', async () => {
    const { accounts } = setup();
    const a = await accounts.findOrCreate(student);
    expect(await accounts.findByEnrollment('E23CSEU2281')).toBeNull(); // still unverified
    await accounts.confirmDetails(a.id, { fullName: 'Typed' });
    expect(await accounts.findByEnrollment('E23CSEU2281')).toEqual({
      accountId: a.id,
      authorId: expect.any(String),
      kind: 'student',
      enrollment: 'E23CSEU2281',
    });
    await accounts.changeStatus(a.id, 'suspended');
    expect(await accounts.findByEnrollment('E23CSEU2281')).toBeNull();
  });

  it('public profiles are first name, enrollment, course and year, keyed by author id, never the account id', async () => {
    const { accounts } = setup();
    const s = await active(accounts, student);
    const t = await active(accounts, staff);
    expect(s.authorId).not.toBe(s.accountId);
    expect(await accounts.getPublicProfile(s.authorId)).toEqual({ name: 'Ansh', enrollment: 'E23CSEU2281', course: 'B.Tech CSE', year: 4 });
    expect(await accounts.getPublicProfile(s.accountId)).toBeNull();
    const many = await accounts.getPublicProfiles([s.authorId, t.authorId, s.authorId, 'unknown']);
    expect([...many.entries()]).toEqual([
      [s.authorId, { name: 'Ansh', enrollment: 'E23CSEU2281', course: 'B.Tech CSE', year: 4 }],
      [t.authorId, { name: 'Rahul', enrollment: null, course: null, year: null }],
    ]);
  });

  it('listPublicProfiles lists active accounts only, oldest first', async () => {
    const { accounts } = setup();
    await active(accounts, student);
    await accounts.findOrCreate(staff); // unverified
    expect(await accounts.listPublicProfiles()).toEqual([{ name: 'Ansh', enrollment: 'E23CSEU2281', course: 'B.Tech CSE', year: 4 }]);
  });

  it('course and year show only while the student allows each ("Show with my name")', async () => {
    const { accounts } = setup();
    const s = await active(accounts, student);
    await accounts.updateVisibility(s.accountId, { course: false });
    expect(await accounts.getPublicProfile(s.authorId)).toMatchObject({ course: null, year: 4 });
    await accounts.updateVisibility(s.accountId, { year: false });
    expect(await accounts.getPublicProfile(s.authorId)).toMatchObject({ course: null, year: null });
  });

  it('a second Microsoft account with the same enrollment is refused', async () => {
    const { accounts } = setup();
    await accounts.findOrCreate(student);
    await expect(accounts.findOrCreate({ ...student, oid: 'oid-9' })).rejects.toMatchObject({ name: 'EnrollmentTaken' });
  });

  it('suspending revokes sessions; reactivating does not', async () => {
    const { accounts, revoked } = setup();
    const s = await active(accounts, student);
    await accounts.changeStatus(s.accountId, 'suspended');
    await accounts.changeStatus(s.accountId, 'active');
    expect(revoked).toEqual([s.accountId]);
  });
});

describe('active days (admin page)', () => {
  it('signing up (confirming details) counts one account.created, after the account is active', async () => {
    const { accounts, statsRepo } = setup();
    const a = await accounts.findOrCreate(student);
    expect((await statsRepo.totals(new Date(0), new Date('2100-01-01'))).get('account.created')).toBeUndefined();
    await accounts.confirmDetails(a.id, { fullName: 'Typed' });
    expect((await statsRepo.totals(new Date(0), new Date('2100-01-01'))).get('account.created')).toBe(1);
  });

  it('marks an account seen at most once per IST day per server', async () => {
    const { accounts, repo, clock } = setup(Date.parse('2026-11-15T18:20:00Z')); // 23:50 IST
    const a = await accounts.findOrCreate(student);
    const writes: string[] = [];
    const markSeen = repo.markSeen.bind(repo);
    repo.markSeen = async (id, day) => {
      writes.push(day);
      await markSeen(id, day);
    };
    await accounts.markSeen(a.id);
    await accounts.markSeen(a.id);
    clock.ms += 20 * 60 * 1000; // 00:10 IST, the next day
    await accounts.markSeen(a.id);
    await accounts.markSeen(a.id);
    expect(writes).toEqual(['2026-11-15', '2026-11-16']);
    expect(await repo.activeByDay('2026-11-01', '2026-11-30')).toEqual([
      { day: '2026-11-15', n: 1 },
      { day: '2026-11-16', n: 1 },
    ]);
  });

  it('a failed mark throws (auth logs it) and is tried again on the next request', async () => {
    const { accounts, repo } = setup();
    const a = await accounts.findOrCreate(student);
    const markSeen = repo.markSeen.bind(repo);
    repo.markSeen = async () => {
      throw new Error('down');
    };
    await expect(accounts.markSeen(a.id)).rejects.toThrow('down');
    repo.markSeen = markSeen;
    await accounts.markSeen(a.id);
    expect(await repo.countActive('2026-11-15', '2026-11-15')).toBe(1);
  });
});

describe('people figures (admin page)', () => {
  it('pages the accounts list newest first, 50 at a time, with a cursor; unverified accounts are left out', async () => {
    const { accounts, repo, clock } = setup();
    for (let i = 0; i < 53; i++) {
      const a = await accounts.findOrCreate({ oid: `oid-${i}`, email: `e23cseu${String(1000 + i)}@bennett.edu.in`, name: `Student ${i}` });
      await accounts.confirmDetails(a.id, { fullName: 'x' });
      clock.ms += 1000;
    }
    await accounts.findOrCreate({ oid: 'pending', email: 'e23cseu9999@bennett.edu.in', name: 'Pending' });
    const people = createPeopleReport({ repo, now: () => new Date(clock.ms) });
    const first = await people.list({});
    expect(first.users).toHaveLength(50);
    expect(first.matching).toBe(53);
    expect(first.users[0]!.name).toBe('Student 52');
    const second = await people.list({ cursor: first.nextCursor! });
    expect(second.users.map((u) => u.name)).toEqual(['Student 2', 'Student 1', 'Student 0']);
    expect(second.nextCursor).toBeNull();
  });

  it('returning users: of those who joined 7–14 days ago, how many were active in the last 7 days', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const { accounts, repo, clock } = setup(Date.parse('2026-11-01T06:00:00Z'));
    const join = async (oid: string, email: string) => {
      const a = await accounts.findOrCreate({ oid, email, name: oid });
      await accounts.confirmDetails(a.id, { fullName: oid });
      return a.id;
    };
    const early = await join('early', 'e23cseu0001@bennett.edu.in'); // 1 Nov: too old for the cohort
    clock.ms += 5 * DAY;
    const back = await join('back', 'e23cseu0002@bennett.edu.in'); // 6 Nov
    const gone = await join('gone', 'e23cseu0003@bennett.edu.in'); // 6 Nov
    clock.ms += 10 * DAY; // 16 Nov: 6 Nov is 10 days ago
    await repo.markSeen(back, '2026-11-14');
    await repo.markSeen(gone, '2026-11-08'); // more than 7 days ago
    await repo.markSeen(early, '2026-11-16');
    const people = createPeopleReport({ repo, now: () => new Date(clock.ms) });
    expect(await people.returning()).toEqual({ cohort: 2, returned: 1 });
  });
});
