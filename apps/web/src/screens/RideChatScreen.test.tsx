import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import type { RideRow } from '../api/mock/seed';
import { renderApp } from '../test/render';

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;
const withRide = (rideId: string, patch: Partial<RideRow>) => (rows: RideRow[]) =>
  rows.map((r) => (r.id === rideId ? { ...r, ...patch } : r));

describe('Ride group chat', () => {
  it('shows the ride, its members, event lines and who said what, by first name only', async () => {
    renderApp({ path: '/rides/ride5/chat' });
    expect(await screen.findByRole('heading', { level: 1, name: 'To Noida Sector 18' })).toBeInTheDocument();
    expect(screen.getByText(/· Kabir, Aarav, Dev$/)).toBeInTheDocument();
    const log = screen.getByRole('log', { name: 'Messages' });
    expect(await within(log).findByText('Aarav joined')).toBeInTheDocument();
    expect(within(log).getByText('Dev joined')).toBeInTheDocument();
    // Others' messages carry their first name; mine say "You".
    expect(within(log).getByText("Hey! I'll be at the hostel circle by 9:50.").textContent).toBe("Aarav: Hey! I'll be at the hostel circle by 9:50.");
    expect(within(log).getByText('Sure, works for me.').textContent).toBe('You: Sure, works for me.');
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
  });

  it('sends a message to the ride', async () => {
    const { user } = renderApp({ path: '/rides/ride5/chat' });
    await screen.findByText('Aarav joined');
    await user.type(screen.getByLabelText('Message'), 'Leaving in 10');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await within(screen.getByRole('log', { name: 'Messages' })).findByText('Leaving in 10')).toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toHaveValue('');
  });

  it('says "You joined" for me as a rider, and offers no Remove', async () => {
    const { user } = renderApp({ path: '/rides/ride6/chat' });
    expect(await screen.findByText('You joined')).toBeInTheDocument();
    expect(screen.getByText('Cab is booked, about 300 each.').textContent).toBe('Meera: Cab is booked, about 300 each.');
    await user.click(screen.getByRole('button', { name: 'Members' }));
    const sheet = screen.getByRole('dialog', { name: 'In this ride' });
    expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['MMeeraHost', 'KKabirYou']);
    expect(within(sheet).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  });

  it('is read-only once the ride has left', async () => {
    const api = createMockApi({ signedIn: true, rides: withRide('ride6', { departAt: new Date(Date.now() - 3 * 3_600_000).toISOString() }) });
    renderApp({ path: '/rides/ride6/chat', api });
    expect(await screen.findByText('This ride has left. The chat is read-only now.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
  });

  it('the host alone sees that nobody has joined yet', async () => {
    renderApp({ path: '/rides/ride3/chat' });
    expect(await screen.findByText('No one has joined yet. Riders you accept join this chat.')).toBeInTheDocument();
  });

  it("isn't available to anyone outside the ride", async () => {
    renderApp({ path: '/rides/ride1/chat' });
    expect(await screen.findByText(/This group chat isn't available/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Messages' })).toHaveAttribute('href', '/plans?tab=messages');
  });

  it('the host removes a rider after confirming: an event line, and they leave the members', async () => {
    const { user, api } = renderApp({ path: '/rides/ride5/chat' });
    await screen.findByText('Dev joined');
    await user.click(screen.getByRole('button', { name: 'Members' }));
    const members = screen.getByRole('dialog', { name: 'In this ride' });
    expect(within(members).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['KKabirHost · You', 'AAaravRemove', 'DDevRemove']);
    await user.click(within(members).getByRole('button', { name: 'Remove Dev' }));

    const confirm = screen.getByRole('dialog', { name: 'Remove Dev?' });
    expect(confirm).toHaveTextContent('Their seat opens up again.');
    await user.click(within(confirm).getByRole('button', { name: 'Remove Dev' }));

    expect(await within(screen.getByRole('log', { name: 'Messages' })).findByText('Dev was removed')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/· Kabir, Aarav$/)).toBeInTheDocument());
    expect((await api.rides.get('ride5')).members.map((m) => m.name)).toEqual(['Kabir', 'Aarav']);
  });

  it('Keep closes the confirm without removing anyone', async () => {
    const { user, api } = renderApp({ path: '/rides/ride5/chat' });
    await screen.findByText('Dev joined');
    await user.click(screen.getByRole('button', { name: 'Members' }));
    await user.click(within(screen.getByRole('dialog', { name: 'In this ride' })).getByRole('button', { name: 'Remove Aarav' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove Aarav?' })).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Remove Aarav?' })).not.toBeInTheDocument());
    expect((await api.rides.get('ride5')).members).toHaveLength(3);
  });

  it('back goes to Messages when opened directly', async () => {
    const { user, router } = renderApp({ path: '/rides/ride6/chat' });
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(router.state.location.pathname).toBe('/plans');
    expect(router.state.location.search).toBe('?tab=messages');
  });

  it('the members sheet links the ride, and back returns to the chat', async () => {
    const { user, router } = renderApp({ path: '/rides/ride6/chat' });
    await screen.findByText('You joined');
    await user.click(screen.getByRole('button', { name: 'Members' }));
    await user.click(screen.getByRole('button', { name: 'Ride details' }));
    expect(router.state.location.pathname).toBe('/rides/ride6');
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(router.state.location.pathname).toBe('/rides/ride6/chat');
  });
});
