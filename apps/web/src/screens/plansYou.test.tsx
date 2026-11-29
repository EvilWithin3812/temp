import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../api/mock';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

describe('Plans', () => {
  it('merges my matches with ride plans by start time', async () => {
    renderApp({ path: '/plans' });
    // My Cricket (in 3 days) comes before the IGI ride (in 6 days).
    const next = await screen.findByRole('region', { name: 'Next up' });
    expect(within(next).getByRole('heading', { name: 'Cricket' })).toBeInTheDocument();
    expect(next).toHaveTextContent('5 of 8');
    expect(within(next).getByText('Yours')).toBeInTheDocument();
    // The organizer goes to Messages, where requests arrive. No group chat for matches.
    expect(within(next).getByRole('link', { name: 'See requests' })).toHaveAttribute('href', '/plans?tab=messages');
    expect(screen.getByRole('link', { name: /IGI Airport ride/ })).toHaveAttribute('href', '/plans/plan_ride1');
    expect(screen.queryByText(/Badminton/)).not.toBeInTheDocument(); // not in it
  });

  it('shows a match I was accepted into, opening its DM', async () => {
    const api = createMockApi({ signedIn: true });
    api.sports.mine = async () => [{
      id: 'm1', sport: 'Badminton', startsAt: new Date(Date.now() + 86_400_000 * 9).toISOString(), playersTotal: 4, playersIn: 4,
      status: 'full', organizer: { name: 'Aarav' }, isMine: false, myRequest: 'accepted', conversationId: 'dm_x',
    }];
    renderApp({ path: '/plans', api });
    const row = await screen.findByRole('link', { name: /Badminton/ });
    expect(row).toHaveAttribute('href', '/messages/dm_x');
    expect(row).toHaveTextContent('4 of 4');
    expect(row).not.toHaveTextContent('Yours');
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
