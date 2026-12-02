import type { Conversation } from '@circle/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SubjectStrip } from './SubjectStrip';

const lostDm = (photoUrl: string | null): Conversation => ({
  id: 'dm_1',
  subject: { kind: 'lost', id: 'l1', itemKind: 'found', what: 'Black earbuds case', photoUrl, status: 'open' },
  role: 'replier',
  other: { name: 'Anonymous', anonymous: true },
  lastMessage: null,
  unread: 0,
  updatedAt: '2026-11-29T10:00:00.000Z',
  canReply: true,
});

describe('SubjectStrip · Lost & Found', () => {
  it("shows the item's photo, what it is and my role", () => {
    render(<SubjectStrip conversation={lostDm('/media/0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60.jpg')} />);
    const strip = screen.getByRole('region', { name: 'Lost and found post' });
    expect(strip).toHaveTextContent('Black earbuds case');
    expect(strip).toHaveTextContent('FOUND');
    expect(strip).toHaveTextContent('Replying');
    expect(strip.querySelector('img')).toHaveAttribute('src', '/media/0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60.jpg');
  });

  it('shows a plain tile when the item has no photo', () => {
    render(<SubjectStrip conversation={lostDm(null)} />);
    const strip = screen.getByRole('region', { name: 'Lost and found post' });
    expect(strip.querySelector('img')).toBeNull();
    expect(strip.querySelector('[aria-label="No photo"]')).not.toBeNull();
  });
});
