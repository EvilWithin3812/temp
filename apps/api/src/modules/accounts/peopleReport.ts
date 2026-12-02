import { z } from 'zod';
import type { AdminPeople, AdminPeopleQuery, AdminUser } from '@circle/shared';
import { addDays, campusDay } from '../../campusTime';
import type { Clock } from '../../clock';
import { AppError } from '../../http/errors';
import { courseName, programmeCodesOf, yearOfStudy } from './enrollment';
import type { PeopleCursor, PeopleFilter, PeopleRepository, PersonRow } from './peopleRepository';

/** Accounts per page on the admin People tab. */
export const ADMIN_PEOPLE_PAGE_SIZE = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Opaque to clients: base64url JSON of the last row's [created_at ISO, id]. */
const cursorShape = z.tuple([z.iso.datetime(), z.uuid()]);

function encodeCursor(r: PersonRow): string {
  return Buffer.from(JSON.stringify([r.createdAt.toISOString(), r.id])).toString('base64url');
}

function decodeCursor(cursor: string): PeopleCursor {
  try {
    const [at, id] = cursorShape.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    return { createdAt: new Date(at), id };
  } catch {
    throw new AppError('invalid', 'cursor: not a valid cursor');
  }
}

export type PeopleReport = ReturnType<typeof createPeopleReport>;

/**
 * The admin page's figures about people (docs/TECH.md decision 29), from identity tables only.
 * Privacy: kind, course and batch appear only here (sign-ups, active counts, the accounts list),
 * never next to anything anyone posted; "last seen" is a date, never a time.
 */
export function createPeopleReport({ repo, now }: { repo: PeopleRepository; now: Clock }) {
  function toUser(r: PersonRow): AdminUser {
    const student = r.kind === 'student' && r.programmeCode !== null && r.batchYear !== null;
    return {
      name: r.fullName ?? '',
      enrollment: r.enrollment,
      kind: r.kind,
      course: student ? courseName(r.programmeCode!) : null,
      year: student ? yearOfStudy(r.batchYear!, now()) : null,
      status: r.status,
      joinedOn: campusDay(r.createdAt),
      lastSeenOn: r.lastSeenDay,
    };
  }

  function filterOf(q: AdminPeopleQuery): PeopleFilter {
    return {
      ...(q.q ? { q: q.q } : {}),
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.course ? { programmeCodes: programmeCodesOf(q.course) } : {}),
      ...(q.batch !== undefined ? { batchYear: q.batch } : {}),
    };
  }

  return {
    /** Signed-up accounts by kind, course (students) and batch, the year they joined (students). */
    async counts(): Promise<AdminPeople['counts']> {
      const groups = await repo.breakdown();
      const byKind = new Map<string, number>();
      const byCourse = new Map<string, number>();
      const byBatch = new Map<number, number>();
      let total = 0;
      for (const g of groups) {
        total += g.n;
        byKind.set(g.kind, (byKind.get(g.kind) ?? 0) + g.n);
        if (g.kind === 'student' && g.programmeCode !== null) {
          const course = courseName(g.programmeCode);
          byCourse.set(course, (byCourse.get(course) ?? 0) + g.n);
        }
        if (g.kind === 'student' && g.batchYear !== null) byBatch.set(g.batchYear, (byBatch.get(g.batchYear) ?? 0) + g.n);
      }
      return {
        total,
        byKind: (['student', 'staff'] as const).map((kind) => ({ kind, n: byKind.get(kind) ?? 0 })),
        byCourse: [...byCourse].map(([course, n]) => ({ course, n })).sort((a, b) => b.n - a.n || a.course.localeCompare(b.course)),
        byBatch: [...byBatch].map(([batch, n]) => ({ batch, n })).sort((a, b) => b.batch - a.batch),
      };
    },

    /** Of the accounts created 7–14 days ago, how many were active in the last 7 IST days (today included). */
    async returning(): Promise<AdminPeople['returning']> {
      const at = now();
      return repo.returning(new Date(at.getTime() - 14 * DAY_MS), new Date(at.getTime() - 7 * DAY_MS), addDays(campusDay(at), -6));
    },

    /** One page of the accounts list (newest first, 50), the total matching, and the next cursor. */
    async list(query: AdminPeopleQuery): Promise<Pick<AdminPeople, 'users' | 'matching' | 'nextCursor'>> {
      const filter = filterOf(query);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      const [rows, matching] = await Promise.all([
        repo.list(filter, after, ADMIN_PEOPLE_PAGE_SIZE + 1),
        repo.countMatching(filter),
      ]);
      const page = rows.slice(0, ADMIN_PEOPLE_PAGE_SIZE);
      const last = page[page.length - 1];
      return {
        users: page.map(toUser),
        matching,
        nextCursor: rows.length > ADMIN_PEOPLE_PAGE_SIZE && last ? encodeCursor(last) : null,
      };
    },

    /** Signed-up accounts (created before `before`, when given). */
    signedUp: (before?: Date) => repo.countSignedUp(before),
    firstSignUp: () => repo.firstSignUp(),
    /** Distinct accounts active on any IST day in [fromDay, toDay]. */
    activeCount: (fromDay: string, toDay: string) => repo.countActive(fromDay, toDay),
    /** IST day → accounts active that day, for [fromDay, toDay]. */
    async activeByDay(fromDay: string, toDay: string): Promise<Map<string, number>> {
      return new Map((await repo.activeByDay(fromDay, toDay)).map((d) => [d.day, d.n]));
    },
  };
}
