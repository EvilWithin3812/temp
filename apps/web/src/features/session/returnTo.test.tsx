import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderApp } from '../../test/render';
import { qk } from '../queryKeys';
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

  it('a shared ride opened after sign-in sits on top of the feed: Back goes to the feed, not to sign-in', async () => {
    saveReturnTo('/rides/ride1');
    const { user, router } = renderApp({ path: '/' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/rides/ride1'));
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(await screen.findByRole('heading', { name: 'Campus' })).toBeInTheDocument();
  });

  it('signing out does not remember the page: the next sign-in on this tab lands on the feed', async () => {
    const { user, router } = renderApp({ path: '/you' });
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(sessionStorage.getItem('circle.returnTo')).toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    const picker = await screen.findByRole('dialog', { name: 'Pick an account' });
    await user.click(within(picker).getByRole('button', { name: /e23bbau0107@bennett\.edu\.in/ }));
    await user.click(await screen.findByRole('button', { name: 'Enter Cirxle' }));
    await screen.findByRole('heading', { name: 'Campus' });
    expect(router.state.location.pathname).toBe('/');
  });

  it('a session that ends while on a chat does not remember the chat for the next sign-in', async () => {
    const { router, api, queryClient } = renderApp({ path: '/messages/dm1' });
    await screen.findByText('Could I pick it up from B-block tonight?');
    // The session ends under the open page (signed out elsewhere, or expired) before anything navigates away.
    await api.auth.signOut();
    act(() => queryClient.setQueryData(qk.me, null));
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(sessionStorage.getItem('circle.returnTo')).toBeNull();
  });
});
