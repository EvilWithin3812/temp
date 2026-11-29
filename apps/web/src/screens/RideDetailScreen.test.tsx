import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/render';

describe('Ride detail', () => {
  it('shows the ride and who is going', async () => {
    renderApp({ path: '/rides/ride1' });
    expect(await screen.findByRole('heading', { level: 1, name: 'To IGI Airport, T3' })).toBeInTheDocument();
    expect(screen.getByText('Leaving campus between 5:30 and 6:00')).toBeInTheDocument();
    expect(screen.getByText('Main gate, security cabin')).toBeInTheDocument();
    expect(screen.getByText('2 left')).toBeInTheDocument();
    const going = screen.getByRole('region', { name: 'Going' });
    expect(within(going).getByText('Aarav')).toBeInTheDocument();
    expect(within(going).getByText('CSE · 3rd year · organizer')).toBeInTheDocument();
    expect(within(going).getByText('Meera')).toBeInTheDocument();
    expect(screen.getByText('“Booking an Uber XL around 5:20. Small bags only.”')).toBeInTheDocument();
  });

  it('Join ride opens the ride chat right away', async () => {
    const { user, router } = renderApp({ path: '/rides/ride1' });
    expect(await screen.findByText('Opens the ride chat right away')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join ride' }));
    expect(router.state.location.pathname).toBe('/plans/plan_ride1');
  });

  it("can't join a full ride", async () => {
    renderApp({ path: '/rides/ride4' });
    expect(await screen.findByRole('button', { name: 'Ride is full' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Join ride' })).not.toBeInTheDocument();
  });

  it('says when a ride is gone', async () => {
    renderApp({ path: '/rides/nope' });
    expect(await screen.findByText('This ride is gone.')).toBeInTheDocument();
  });

  it('goes back to Explore when opened directly', async () => {
    const { user, router } = renderApp({ path: '/rides/ride1' });
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(router.state.location.pathname).toBe('/explore/rides');
  });
});
