import { describe, expect, it } from 'vitest';
import type { Me } from '@circle/shared';
import { ordinalYear, planName, visibilityPreview } from './visibility';

const me: Me = {
  kind: 'student', firstName: 'Kabir', fullName: 'Kabir Malhotra', enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4,
  maskedEmail: 'k••••••@bennett.edu.in', rideNameStyle: 'first',
  visibility: { photo: true, course: true, year: true, interests: false }, blockedCount: 0,
};

describe('visibility', () => {
  it('builds the preview from allowed fields only and never includes the email', () => {
    expect(visibilityPreview(me)).toBe('with photo · BBA (Hons) · 4th year');
    const none = { ...me, visibility: { photo: false, course: false, year: false, interests: false } };
    expect(visibilityPreview(none)).toBe('first name only');
    expect(visibilityPreview(me)).not.toContain('@');
  });
  it('skips course and year that staff do not have', () => {
    expect(visibilityPreview({ ...me, kind: 'staff', enrollment: null, course: null, year: null })).toBe('with photo');
  });
  it('ordinals', () => {
    expect([1, 2, 3, 4, 11].map(ordinalYear)).toEqual(['1st year', '2nd year', '3rd year', '4th year', '11th year']);
  });
  it('plan name style', () => {
    expect(planName(me)).toBe('Kabir');
    expect(planName({ ...me, rideNameStyle: 'first_initial' })).toBe('Kabir M.');
  });
});
