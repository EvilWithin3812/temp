import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../api/mock';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

describe('Plans', () => {
  it('shows the next plan with a countdown and the later list', async () => {
    renderApp({ path: '/plans' });
    const next = await screen.findByRole('region', { name: 'Next up' });
    expect(within(next).getByRole('heading', { name: 'Badminton doubles' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /IGI Airport ride/ })).toBeInTheDocument();
  });

  it('leaving a plan removes it', async () => {
    const { user } = renderApp({ path: '/plans' });
    await user.click(await screen.findByRole('button', { name: 'Options for IGI Airport ride' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave plan' }));
    expect(await screen.findByText('You left the plan and its chat.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /IGI Airport ride/ })).not.toBeInTheDocument();
  });

  it('opens the chat and sends a message', async () => {
    const { user } = renderApp({ path: '/plans/plan_ride1' });
    const log = await screen.findByRole('log', { name: 'Messages' });
    expect(await within(log).findByText('Perfect, my flight is 9:40.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Message'), 'On my way');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await within(log).findByText('On my way')).toBeInTheDocument();
  });
});

describe('You', () => {
  it('shows the masked email only under Never shown, and toggles visibility', async () => {
    const { user } = renderApp({ path: '/you' });
    expect(await screen.findByText('e••••••@bennett.edu.in')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('e23bbau0107@');
    expect(screen.getByText(/with photo · BBA \(Hons\) · 4th year/)).toBeInTheDocument();
    expect(screen.getByText('Verified Bennett student')).toBeInTheDocument();
    expect(screen.queryByText(/simulated/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Course' }));
    expect(await screen.findByText(/with photo · 4th year/)).toBeInTheDocument();
  });

  it('shows staff as Bennett staff, with no enrollment number', async () => {
    renderApp({ path: '/you', api: mockApiWithAuth({ getMe: async () => staffMe }) });
    expect(await screen.findByText('Bennett staff')).toBeInTheDocument();
    expect(screen.getByText('Verified Bennett staff')).toBeInTheDocument();
    expect(screen.queryByText(/Buy & Sell/)).not.toBeInTheDocument();
  });

  it('signs out from all devices', async () => {
    const api = createMockApi({ signedIn: true });
    const signOutEverywhere = vi.spyOn(api.auth, 'signOutEverywhere');
    const { user, router } = renderApp({ path: '/you', api });
    await user.click(await screen.findByRole('button', { name: 'Sign out from all devices' }));
    await screen.findByRole('heading', { level: 1, name: /Where campus/ });
    expect(signOutEverywhere).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('signs out', async () => {
    const { user, router } = renderApp({ path: '/you' });
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { level: 1 });
    expect(router.state.location.pathname).toBe('/sign-in');
  });
});
