import { randomUUID } from 'node:crypto';
import type { AccountsRepository } from './repository';
import { EnrollmentTaken, type Account } from './types';

/** In-memory identity store for unit tests. Same contract as the Postgres one. */
export function createMemoryAccountsRepository(): AccountsRepository {
  const rows = new Map<string, Account & { msOid: string }>(); // insertion order = creation order
  const copy = ({ msOid: _msOid, ...a }: Account & { msOid: string }): Account => ({ ...a, visibility: { ...a.visibility } });
  const find = (pred: (a: Account & { msOid: string }) => boolean) => {
    for (const r of rows.values()) if (pred(r)) return copy(r);
    return null;
  };

  return {
    async findByOid(msOid) {
      return find((r) => r.msOid === msOid);
    },
    async findById(id) {
      return find((r) => r.id === id);
    },
    async findByEnrollment(enrollment) {
      return find((r) => r.enrollment === enrollment);
    },
    async findByAuthorIds(authorIds) {
      const wanted = new Set(authorIds);
      return [...rows.values()].filter((r) => r.authorId !== null && wanted.has(r.authorId)).map(copy);
    },
    async listActive() {
      return [...rows.values()].filter((r) => r.status === 'active').map(copy);
    },
    async insertIfAbsent(a) {
      if (find((r) => r.msOid === a.msOid)) return;
      if (a.enrollment !== null && find((r) => r.enrollment === a.enrollment)) throw new EnrollmentTaken();
      const id = randomUUID();
      rows.set(id, {
        ...a,
        id,
        status: 'unverified',
        visibility: { photo: true, course: true, year: true, interests: false },
        authorId: null,
      });
    },
    async withLockedAccount(id, fn) {
      // Single-threaded: no lock needed. Writes apply directly (tests don't exercise rollback).
      const row = () => {
        const r = rows.get(id);
        if (!r) throw new Error('Account vanished during update.');
        return r;
      };
      const current = rows.get(id);
      return fn(current ? copy(current) : null, {
        async updateConfirmed(v) {
          Object.assign(row(), { status: v.status, fullName: v.fullName });
          return copy(row());
        },
        async insertAuthorLink() {
          if (row().authorId !== null) throw new Error('Author link already exists.');
          row().authorId = randomUUID();
        },
        async updateStatus(status) {
          row().status = status;
        },
      });
    },
  };
}
