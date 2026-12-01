import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar } from './Avatar';

describe('Avatar', () => {
  it('shows initials, never a photo', () => {
    expect(render(<Avatar name="Riya" />).container.textContent).toBe('R');
    expect(render(<Avatar name="Kabir Malhotra" />).container.textContent).toBe('KM');
    expect(document.querySelector('img')).toBeNull();
  });
  it('shows a mask, not letters, for anonymous people', () => {
    const { container } = render(<Avatar name="Anonymous" anonymous />);
    expect(container.textContent).toBe('');
    expect(container.querySelector('svg')).not.toBeNull();
  });
});
