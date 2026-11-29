import { describe, expect, it } from 'vitest';
import { classifyEmail, courseName, maskEmail, yearOfStudy } from '../src/modules/accounts/enrollment';

describe('classifyEmail', () => {
  it('parses a student enrollment number, uppercased', () => {
    expect(classifyEmail('e23cseu2281@bennett.edu.in')).toEqual({
      kind: 'student',
      enrollment: 'E23CSEU2281',
      programmeCode: 'CSEU',
      batchYear: 2023,
    });
  });

  it('accepts 3 to 5 programme letters', () => {
    expect(classifyEmail('s22bba1234@bennett.edu.in')).toMatchObject({ programmeCode: 'BBA', batchYear: 2022 });
    expect(classifyEmail('E24BBAUX0001@bennett.edu.in')).toMatchObject({ programmeCode: 'BBAUX' });
  });

  it('treats anything else as staff', () => {
    for (const email of ['rahul.sharma@bennett.edu.in', 'e23cs2281@bennett.edu.in', 'e23cseuxx2281@bennett.edu.in', 'e2cseu2281@bennett.edu.in']) {
      expect(classifyEmail(email)).toEqual({ kind: 'staff' });
    }
  });
});

describe('maskEmail', () => {
  it('keeps only the first character', () => {
    const email = 'e23cseu2281@bennett.edu.in';
    expect(maskEmail(email, classifyEmail(email))).toBe('E••••••@bennett.edu.in');
    const staff = 'rahul.sharma@bennett.edu.in';
    expect(maskEmail(staff, classifyEmail(staff))).toBe('r••••••@bennett.edu.in');
  });
});

describe('courseName', () => {
  it('maps known codes and falls back to Other', () => {
    expect(courseName('CSEU')).toBe('B.Tech CSE');
    expect(courseName('BBAU')).toBe('BBA (Hons)');
    expect(courseName('XYZ')).toBe('Other');
  });
});

describe('yearOfStudy', () => {
  it('counts academic years from 1 August', () => {
    expect(yearOfStudy(2023, new Date('2026-11-15T00:00:00Z'))).toBe(4);
    expect(yearOfStudy(2023, new Date('2026-07-31T12:00:00Z'))).toBe(3);
    expect(yearOfStudy(2023, new Date('2026-08-01T00:00:00+05:30'))).toBe(4);
    expect(yearOfStudy(2026, new Date('2026-09-01T00:00:00Z'))).toBe(1);
  });

  it('clamps to 1..6', () => {
    expect(yearOfStudy(2026, new Date('2026-03-01T00:00:00Z'))).toBe(1);
    expect(yearOfStudy(2015, new Date('2026-11-15T00:00:00Z'))).toBe(6);
  });
});
