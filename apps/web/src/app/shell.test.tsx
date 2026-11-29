import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/render';

describe('app shell', () => {
  it('sends signed-out students to sign in', async () => {
    const { router } = renderApp({ signedIn: false });
    await screen.findByRole('heading', { level: 1 });
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('shows the floating nav with Feed · Explore · + · Plans · You', async () => {
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Feed' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Explore' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Create' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'You' })).toBeInTheDocument();
  });

  it('opens the Create menu and a create sheet from it', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Create' }));
    const menu = screen.getByRole('menu', { name: 'Create' });
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(5);
    await user.click(within(menu).getByRole('menuitem', { name: /Ride/ }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'New ride' })).toBeInTheDocument();
  });

  it('Post in the Create menu opens Compose', async () => {
    const { user, router } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('menuitem', { name: /Post/ }));
    expect(router.state.location.pathname).toBe('/compose');
  });
});
