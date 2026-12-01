import { describe, expect, it } from 'vitest';
import { canTransitionNotification, NOTIFICATION_TRANSITIONS, notificationStatus } from './notificationState';

describe('notification state machine', () => {
  it('unread → read only, never back', () => {
    expect(NOTIFICATION_TRANSITIONS).toEqual({ unread: ['read'], read: [] });
    expect(canTransitionNotification('unread', 'read')).toBe(true);
    expect(canTransitionNotification('read', 'unread')).toBe(false);
    expect(canTransitionNotification('read', 'read')).toBe(false);
  });

  it('is derived from read_at', () => {
    expect(notificationStatus(null)).toBe('unread');
    expect(notificationStatus(new Date())).toBe('read');
  });
});
