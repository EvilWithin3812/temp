import { randomUUID } from 'node:crypto';
import type { Clock } from '../../clock';
import type { PeopleFilter, PeopleRepository, PersonRow } from './peopleRepository';
import type { AccountsRepository } from './repository';
import { EnrollmentTaken, type Account } from './types';

type Row = Account & { msOid: string; createdAt: Date };

/**
 * In-memory identity store for unit tests. Same contracts as the Postgres ones: the accounts
 * repository and the admin page's people figures (one store, so both see the same accounts).
 */
export function createMemoryAccountsRepository(now: Clock = () => new Date()): AccountsRepository & PeopleRepository {
  const rows = new Map<string, Row>(); // insertion order = creation order
  /** `${accountId}|${day}` */
  const seen = new Set<string>();
  const copy = ({ msOid: _msOid, createdAt: _createdAt, ...a }: Row): Account => ({ ...a, visibility: { ...a.visibility } });
  const find = (pred: (a: Row) => boolean) => {
    for (const r of rows.values()) if (pred(r)) return copy(r);
    return null;
  };

  const signedUp = () => [...rows.values()].filter((r) => r.status !== 'unverified');
  const lastSeen = (id: string): string | null => {
    let last: string | null = null;
    for (const key of seen) {
      const [accountId, day] = key.split('|') as [string, string];
      if (accountId === id && (last === null || day > last)) last = day;
    }
    return last;
  };
  const daysSeen = () => [...seen].map((key) => key.split('|') as [string, string]);

  function matches(r: Row, f: PeopleFilter): boolean {
    if (f.q) {
      const q = f.q.toLowerCase();
      if (!(r.fullName ?? '').toLowerCase().includes(q) && !(r.enrollment ?? '').toLowerCase().includes(q)) return false;
    }
    if (f.kind && r.kind !== f.kind) return false;
    if (f.programmeCodes) {
      const codes = f.programmeCodes;
      if (r.programmeCode === null) return false;
      if ('in' in codes ? !codes.in.includes(r.programmeCode) : codes.notIn.includes(r.programmeCode)) return false;
    }
    if (f.batchYear !== undefined && r.batchYear !== f.batchYear) return false;
    return true;
  }

  /** Newest first: created_at desc, then id desc. */
  const newestFirst = (a: Row, b: Row) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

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
        visibility: { course: true, year: true, interests: false },
        authorId: null,
        createdAt: now(),
      });
    },
    async markSeen(accountId, day) {
      if (rows.has(accountId)) seen.add(`${accountId}|${day}`);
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
        async updateVisibility(visibility) {
          row().visibility = { ...visibility };
          return copy(row());
        },
      });
    },

    // People figures (admin page).
    async countSignedUp(before) {
      return signedUp().filter((r) => !before || r.createdAt < before).length;
    },
    async firstSignUp() {
      const times = signedUp().map((r) => r.createdAt.getTime());
      return times.length ? new Date(Math.min(...times)) : null;
    },
    async breakdown() {
      const groups = new Map<string, { kind: Row['kind']; programmeCode: string | null; batchYear: number | null; n: number }>();
      for (const r of signedUp()) {
        const key = `${r.kind}|${r.programmeCode}|${r.batchYear}`;
        const g = groups.get(key);
        if (g) g.n += 1;
        else groups.set(key, { kind: r.kind, programmeCode: r.programmeCode, batchYear: r.batchYear, n: 1 });
      }
      return [...groups.values()];
    },
    async list(filter, after, limit) {
      return signedUp()
        .filter((r) => matches(r, filter))
        .sort(newestFirst)
        .filter((r) => !after || newestFirst(r, { ...r, createdAt: after.createdAt, id: after.id }) > 0)
        .slice(0, limit)
        .map(
          (r): PersonRow => ({
            id: r.id,
            kind: r.kind,
            status: r.status,
            fullName: r.fullName,
            enrollment: r.enrollment,
            programmeCode: r.programmeCode,
            batchYear: r.batchYear,
            createdAt: r.createdAt,
            lastSeenDay: lastSeen(r.id),
          }),
        );
    },
    async countMatching(filter) {
      return signedUp().filter((r) => matches(r, filter)).length;
    },
    async countActive(fromDay, toDay) {
      return new Set(daysSeen().filter(([, d]) => d >= fromDay && d <= toDay).map(([id]) => id)).size;
    },
    async activeByDay(fromDay, toDay) {
      const byDay = new Map<string, number>();
      for (const [, d] of daysSeen()) if (d >= fromDay && d <= toDay) byDay.set(d, (byDay.get(d) ?? 0) + 1);
      return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, n]) => ({ day, n }));
    },
    async returning(createdFrom, createdTo, seenFromDay) {
      const cohort = signedUp().filter((r) => r.createdAt >= createdFrom && r.createdAt < createdTo);
      const returned = cohort.filter((r) => daysSeen().some(([id, d]) => id === r.id && d >= seenFromDay));
      return { cohort: cohort.length, returned: returned.length };
    },
  };
}
