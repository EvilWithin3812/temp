import { describe, expect, it } from 'vitest';
import { createAccountsService } from './service';
import { createMemoryAccountsRepository } from './memoryRepository';

/** The interface content modules and the dev login use, on the in-memory repository. */
function setup() {
  const revoked: string[] = [];
  const accounts = createAccountsService({
    repo: createMemoryAccountsRepository(),
    now: () => new Date('2026-11-15T10:00:00Z'),
    onRevoked: async (id) => {
      revoked.push(id);
    },
  });
  return { accounts, revoked };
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

  it('public profiles are first name + enrollment, keyed by author id, never the account id', async () => {
    const { accounts } = setup();
    const s = await active(accounts, student);
    const t = await active(accounts, staff);
    expect(s.authorId).not.toBe(s.accountId);
    expect(await accounts.getPublicProfile(s.authorId)).toEqual({ name: 'Ansh', enrollment: 'E23CSEU2281' });
    expect(await accounts.getPublicProfile(s.accountId)).toBeNull();
    const many = await accounts.getPublicProfiles([s.authorId, t.authorId, s.authorId, 'unknown']);
    expect([...many.entries()]).toEqual([
      [s.authorId, { name: 'Ansh', enrollment: 'E23CSEU2281' }],
      [t.authorId, { name: 'Rahul', enrollment: null }],
    ]);
  });

  it('listPublicProfiles lists active accounts only, oldest first', async () => {
    const { accounts } = setup();
    await active(accounts, student);
    await accounts.findOrCreate(staff); // unverified
    expect(await accounts.listPublicProfiles()).toEqual([{ name: 'Ansh', enrollment: 'E23CSEU2281' }]);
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
