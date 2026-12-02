import { UNIVERSITY_DOMAIN } from '@circle/shared';

/**
 * Pure rules for turning a Bennett email into what we keep. The raw email never leaves this
 * step: callers store only the derived fields and the masked email.
 */

const ENROLLMENT = /^([A-Z])(\d{2})([A-Z]{3,5})(\d{4})$/i;

export type BennettIdentity =
  | { kind: 'student'; enrollment: string; programmeCode: string; batchYear: number }
  | { kind: 'staff' };

/** `email` must already be checked to end in the university domain. */
export function classifyEmail(email: string): BennettIdentity {
  const local = localPart(email);
  const m = ENROLLMENT.exec(local);
  if (!m) return { kind: 'staff' };
  return {
    kind: 'student',
    enrollment: local.toUpperCase(),
    programmeCode: m[3]!.toUpperCase(),
    batchYear: 2000 + Number(m[2]),
  };
}

/** `E23CSEU2281@bennett.edu.in` → `E••••••@bennett.edu.in`. Students keep the uppercase letter. */
export function maskEmail(email: string, identity: BennettIdentity): string {
  const first = identity.kind === 'student' ? identity.enrollment[0]! : localPart(email).toLowerCase()[0] ?? '';
  return `${first}••••••${UNIVERSITY_DOMAIN}`;
}

const COURSES: Record<string, string> = {
  CSEU: 'B.Tech CSE',
  BBAU: 'BBA (Hons)',
};

export function courseName(programmeCode: string): string {
  return COURSES[programmeCode] ?? 'Other';
}

/** The programme codes a course name (as `courseName` gives it) stands for; 'Other' is every unlisted code. */
export function programmeCodesOf(course: string): { in: string[] } | { notIn: string[] } {
  const known = Object.keys(COURSES);
  if (course === 'Other') return { notIn: known };
  return { in: known.filter((code) => COURSES[code] === course) };
}

/** Campus time (IST, UTC+5:30), so the academic year flips at midnight on 1 August in India. */
const IST_OFFSET_MS = 330 * 60 * 1000;
const AUGUST = 7; // 0-based month

/** Academic years start 1 August. Nov 2026 with batch 2023 → 4. Clamped to 1..6. */
export function yearOfStudy(batchYear: number, now: Date): number {
  const campus = new Date(now.getTime() + IST_OFFSET_MS);
  const year = campus.getUTCFullYear() - batchYear + (campus.getUTCMonth() >= AUGUST ? 1 : 0);
  return Math.min(6, Math.max(1, year));
}

function localPart(email: string): string {
  const at = email.lastIndexOf('@');
  return at === -1 ? email : email.slice(0, at);
}
