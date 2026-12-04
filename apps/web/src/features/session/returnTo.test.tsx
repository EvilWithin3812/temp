import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderApp } from '../../test/render';
import { isReturnPath, saveReturnTo, takeReturnTo } from './returnTo';

beforeEach(() => sessionStorage.clear());

describe('return to a shared link after sign-in', () => {
  it('keeps only paths inside the app', () => {
    for (const ok of ['/post/p2', '/rides/ride1?x=1', '/games/m3#top']) expect(isReturnPath(ok)).toBe(true);
    for (const bad of ['//evil.example/post', 'https://evil.example', '/\\evil.example', 'post/p2', '/', '/sign-in', '/sign-in?next=x']) {
      expect(isReturnPath(bad)).toBe(false);
    }
  });

  it('is read once', () => {
    saveReturnTo('/post/p2');
    expect(takeReturnTo()).toBe('/post/p2');
    expect(takeReturnTo()).toBeNull();
  });

  it('a signed-out visitor to a post is sent to sign in, and the post is remembered', async () => {
    const { router } = renderApp({ path: '/post/p2', signedIn: false });
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(sessionStorage.getItem('circle.returnTo')).toBe('/post/p2');
  });

  it('after sign-in (back on the feed) the remembered post opens, once', async () => {
    saveReturnTo('/post/p2');
    const { router } = renderApp({ path: '/' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/post/p2'));
    // The post itself, not the feed's heading from before the jump.
    expect(await screen.findByRole('heading', { level: 1, name: /one-page summary/ })).toBeInTheDocument();
    expect(takeReturnTo()).toBeNull();
  });
});
