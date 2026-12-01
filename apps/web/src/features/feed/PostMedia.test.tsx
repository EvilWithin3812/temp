import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PostMedia as Media } from '@circle/shared';
import { renderApp } from '../../test/render';
import { PostMedia } from './PostMedia';

const photos = (n: number): Media => ({
  kind: 'photos',
  photos: Array.from({ length: n }, (_, i) => ({ url: `/photo-${i + 1}.svg`, alt: `Photo number ${i + 1}` })),
});

describe('PostMedia', () => {
  it('shows several photos with a counter and dots that follow the arrow keys', async () => {
    const user = userEvent.setup();
    const { container } = render(<PostMedia media={photos(4)} />);
    const strip = screen.getByRole('group', { name: 'Photos, 1 of 4' });
    const imgs = within(strip).getAllByRole('img');
    expect(imgs.map((img) => img.getAttribute('alt'))).toEqual(['Photo number 1', 'Photo number 2', 'Photo number 3', 'Photo number 4']);
    expect(imgs[0]).toHaveAttribute('loading', 'lazy');
    expect(screen.getByText('1/4')).toBeInTheDocument();
    expect(container.querySelectorAll('.dot')).toHaveLength(4);
    expect(container.querySelectorAll('.dotOn')).toHaveLength(1);

    strip.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('2/4')).toBeInTheDocument();
    expect(strip).toHaveAccessibleName('Photos, 2 of 4');
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByText('1/4')).toBeInTheDocument();
  });

  it('shows a single photo without counter or dots', () => {
    const { container } = render(<PostMedia media={photos(1)} />);
    expect(screen.getByRole('img', { name: 'Photo number 1' })).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByText('1/1')).not.toBeInTheDocument();
    expect(container.querySelectorAll('.dot')).toHaveLength(0);
  });

  it('shows a muted video with poster, sound toggle and duration', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PostMedia media={{ kind: 'video', url: '/clip.mp4', posterUrl: '/clip.jpg', durationSec: 6, alt: 'A short clip' }} />,
    );
    const video = container.querySelector('video')!;
    expect(video).toHaveAttribute('poster', '/clip.jpg');
    expect(video).toHaveAttribute('aria-label', 'A short clip');
    expect(video.muted).toBe(true);
    expect(screen.getByText('0:06')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play video' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Turn sound on' }));
    expect(screen.getByRole('button', { name: 'Turn sound off' })).toBeInTheDocument();
    expect(video.muted).toBe(false);
  });

  it('tapping the video plays it, and tapping again pauses it (it can always be stopped)', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PostMedia media={{ kind: 'video', url: '/clip.mp4', posterUrl: '/clip.jpg', durationSec: 6, alt: 'A short clip' }} />,
    );
    const video = container.querySelector('video')!;
    video.play = () => {
      video.dispatchEvent(new Event('play'));
      return Promise.resolve();
    };
    video.pause = () => video.dispatchEvent(new Event('pause'));

    await user.click(video);
    expect(screen.queryByRole('button', { name: 'Play video' })).not.toBeInTheDocument();
    await user.click(video);
    expect(screen.getByRole('button', { name: 'Play video' })).toBeInTheDocument();
    expect(video.muted).toBe(true);
  });

  it('appears on seeded feed posts', async () => {
    renderApp();
    const benches = await screen.findByRole('article', { name: /Shaded benches/ });
    expect(within(benches).getByRole('group', { name: 'Photos, 1 of 4' })).toBeInTheDocument();
    const notes = screen.getByRole('article', { name: /one-page summary/ });
    expect(within(notes).getAllByRole('img', { name: /DBMS notes/ })).toHaveLength(1);
    const geyser = screen.getByRole('article', { name: /geyser in B-block/ });
    expect(within(geyser).getByText('0:06')).toBeInTheDocument();
  });
});
