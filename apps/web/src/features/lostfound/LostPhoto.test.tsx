import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LostPhoto } from './LostPhoto';

describe('LostPhoto', () => {
  it('shows the photo from its /media URL, described by what it is', () => {
    render(<LostPhoto photoUrl="/media/0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60.jpg" what="Blue Bottle" />);
    const img = screen.getByRole('img', { name: 'Photo of blue bottle' });
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', '/media/0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60.jpg');
  });

  it('shows a plain "No photo" tile without a URL', () => {
    render(<LostPhoto photoUrl={null} what="Grey hoodie" />);
    const tile = screen.getByRole('img', { name: 'No photo' });
    expect(tile.tagName).toBe('SPAN');
    expect(document.querySelector('img')).toBeNull();
  });
});
