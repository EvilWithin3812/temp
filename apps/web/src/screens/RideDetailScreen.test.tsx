import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import type { RideRow } from '../api/mock/seed';
import { renderApp } from '../test/render';

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;

describe('Ride detail', () => {
  it('shows the ride and who is going, by first name only', async () => {
    renderApp({ path: '/rides/ride1' });
    expect(await screen.findByRole('heading', { level: 1, name: 'To IGI Airport, T3' })).toBeInTheDocument();
    expect(screen.getByText('Leaving campus between 5:30 and 6:00')).toBeInTheDocument();
    expect(screen.getByText('Main gate, security cabin')).toBeInTheDocument();
    expect(screen.getByText('2 left')).toBeInTheDocument();
    const going = screen.getByRole('region', { name: 'Going' });
    const names = within(going).getAllByRole('listitem').map((li) => li.textContent);
    expect(names).toEqual(['AAaravHost', 'MMeera']);
    // No course, year, enrollment number or email.
    expect(going.textContent).not.toMatch(/CSE|BBA|year/);
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
    expect(screen.getByText('“Booking an Uber XL around 5:20. Small bags only.”')).toBeInTheDocument();
  });

  it('Ask for a seat opens a private DM with the owner, then shows Requested', async () => {
    const { user, router } = renderApp({ path: '/rides/ride1' });
    expect(await screen.findByText('Opens a private chat with Aarav')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ask for a seat' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
    expect(await screen.findByRole('region', { name: 'Seat request' })).toHaveTextContent('Request sent · waiting for Aarav');
  });

  it("can't ask on a full ride, and there's no way to contact the owner", async () => {
    renderApp({ path: '/rides/ride4' });
    expect(await screen.findByRole('button', { name: 'Ride is full' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Ask for a seat' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Message/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Going' })).getByText('Dev')).toBeInTheDocument();
  });

  it('my own ride offers Edit and my seat requests', async () => {
    const { user, router } = renderApp({ path: '/rides/ride3' });
    await user.click(await screen.findByRole('button', { name: 'Seat requests' }));
    expect(router.state.location.pathname).toBe('/plans');
    expect(router.state.location.search).toBe('?tab=messages');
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

describe('Ride detail: leaving', () => {
  /** I'm in Aarav's IGI ride (4 seats: Aarav, Meera, me), with our DM. */
  const riding = (rides?: (rows: RideRow[]) => RideRow[]) => createMockApi({
    signedIn: true,
    ...(rides ? { rides } : {}),
    seatRequests: (rows) => [...rows, { id: 'sr_me', rideId: 'ride1', riderId: 'a_me', status: 'accepted' }],
    conversations: (rows) => [...rows, { id: 'dm_igi', subject: { kind: 'ride', rideId: 'ride1' }, starterId: 'a_me', ownerId: 'a_451', createdAt: new Date().toISOString(), readCount: {} }],
  });

  it('an accepted rider leaves after confirming: toast, the seat goes back, and Ask for a seat returns', async () => {
    const { user } = renderApp({ path: '/rides/ride1', api: riding() });
    expect(await screen.findByRole('button', { name: 'Message Aarav' })).toBeInTheDocument();
    expect(screen.getByText('1 left')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Leave ride' }));

    const sheet = screen.getByRole('dialog', { name: 'Leave this ride?' });
    expect(sheet).toHaveTextContent("Your seat goes back to Aarav. You can ask again later if there's still room.");
    await user.click(within(sheet).getByRole('button', { name: 'Leave ride' }));

    expect(await screen.findByText('You left the ride')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Ask for a seat' })).toBeInTheDocument();
    expect(screen.getByText('2 left')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Going' })).queryByText('Kabir')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave ride' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Leave this ride?' })).not.toBeInTheDocument();
  });

  it('Stay closes the sheet without leaving', async () => {
    const api = riding();
    const { user } = renderApp({ path: '/rides/ride1', api });
    await user.click(await screen.findByRole('button', { name: 'Leave ride' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Leave this ride?' })).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Leave this ride?' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Leave ride' })).toBeInTheDocument();
    expect(screen.getByText('1 left')).toBeInTheDocument();
    expect((await api.rides.get('ride1')).myRequest).toBe('accepted');
  });

  it('a previously full ride shows Join again once someone leaves it', async () => {
    const api = riding((rows) => rows.map((r) => (r.id === 'ride1' ? { ...r, seatsTotal: 3, status: 'full' as const } : r)));
    const { user, router } = renderApp({ path: '/explore/rides', api });
    const card = () => screen.findByRole('listitem', { name: /IGI Airport, T3/ });
    expect(within(await card()).getByText('No seats left')).toBeInTheDocument();
    expect(within(await card()).getByText("You're in")).toBeInTheDocument();

    await act(() => router.navigate('/rides/ride1'));
    await user.click(await screen.findByRole('button', { name: 'Leave ride' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Leave this ride?' })).getByRole('button', { name: 'Leave ride' }));
    expect(await screen.findByRole('button', { name: 'Ask for a seat' })).toBeInTheDocument();

    await act(() => router.navigate('/explore/rides'));
    await waitFor(async () => expect(within(await card()).getByText('1 seat left')).toBeInTheDocument());
    expect(within(await card()).getByRole('button', { name: 'Ask for a seat to IGI Airport, T3' })).toBeInTheDocument();
    expect(within(await card()).queryByText('Full')).not.toBeInTheDocument();
  });

  it('offers no Leave ride once the ride has departed, nor to riders not in it', async () => {
    renderApp({ path: '/rides/ride1', api: riding((rows) => rows.map((r) => (r.id === 'ride1' ? { ...r, departAt: new Date(Date.now() - 60_000).toISOString() } : r))) });
    expect(await screen.findByRole('button', { name: 'Message Aarav' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave ride' })).not.toBeInTheDocument();
  });

  it('is not offered on a ride I have not joined', async () => {
    renderApp({ path: '/rides/ride1' });
    expect(await screen.findByRole('button', { name: 'Ask for a seat' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave ride' })).not.toBeInTheDocument();
  });
});

describe('Ride detail: group chat', () => {
  it('the host and riders open the group chat; others do not see it', async () => {
    const { user, router } = renderApp({ path: '/rides/ride6' });
    await user.click(await screen.findByRole('button', { name: 'Open group chat' }));
    expect(router.state.location.pathname).toBe('/rides/ride6/chat');
    await act(() => router.navigate('/rides/ride5'));
    expect(await screen.findByRole('button', { name: 'Open group chat' })).toBeInTheDocument();
    await act(() => router.navigate('/rides/ride1'));
    expect(await screen.findByRole('button', { name: 'Ask for a seat' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open group chat' })).not.toBeInTheDocument();
  });

  it('marks me in the Going list', async () => {
    renderApp({ path: '/rides/ride6' });
    const going = await screen.findByRole('region', { name: 'Going' });
    expect(within(going).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['MMeeraHost', 'KKabirYou']);
    expect(within(going).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  });
});

describe('Ride detail: the host removes a rider', () => {
  it('Remove asks first, then frees the seat', async () => {
    const { user } = renderApp({ path: '/rides/ride5' });
    expect(await screen.findByText('1 left')).toBeInTheDocument();
    const going = screen.getByRole('region', { name: 'Going' });
    expect(within(going).queryByRole('button', { name: 'Remove Kabir' })).not.toBeInTheDocument();
    await user.click(within(going).getByRole('button', { name: 'Remove Aarav' }));

    const sheet = screen.getByRole('dialog', { name: 'Remove Aarav?' });
    expect(sheet).toHaveTextContent("Their seat opens up again. Aarav leaves the group chat and can't ask for a seat in this ride again.");
    await user.click(within(sheet).getByRole('button', { name: 'Remove Aarav' }));

    expect(await screen.findByText('Aarav was removed')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Going' })).queryByText('Aarav')).not.toBeInTheDocument());
    expect(screen.getByText('2 left')).toBeInTheDocument();
  });

  it('offers no Remove once the ride has departed', async () => {
    const api = createMockApi({
      signedIn: true,
      rides: (rows) => rows.map((r) => (r.id === 'ride5' ? { ...r, departAt: new Date(Date.now() - 60_000).toISOString() } : r)),
    });
    renderApp({ path: '/rides/ride5', api });
    const going = await screen.findByRole('region', { name: 'Going' });
    expect(within(going).getByText('Dev')).toBeInTheDocument();
    expect(within(going).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave ride' })).not.toBeInTheDocument();
  });

  it('a removed rider sees why, and cannot ask again', async () => {
    const api = createMockApi({ signedIn: true, seatRequests: (rows) => [...rows, { id: 'sr_me', rideId: 'ride1', riderId: 'a_me', status: 'removed' }] });
    renderApp({ path: '/rides/ride1', api });
    expect(await screen.findByText('The host removed you from this ride')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Removed from this ride' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Ask for a seat' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open group chat' })).not.toBeInTheDocument();
  });
});

describe('Ride detail: the host leaves', () => {
  it('says who becomes the host, then hands the ride over', async () => {
    const { user } = renderApp({ path: '/rides/ride5' });
    await user.click(await screen.findByRole('button', { name: 'Leave ride' }));
    const sheet = screen.getByRole('dialog', { name: 'Leave this ride?' });
    expect(sheet).toHaveTextContent('Aarav becomes the host. Anyone still waiting for a seat is declined, and you leave the group chat.');
    await user.click(within(sheet).getByRole('button', { name: 'Leave ride' }));

    expect(await screen.findByText('You left the ride. Aarav is the host now.')).toBeInTheDocument();
    const going = screen.getByRole('region', { name: 'Going' });
    await waitFor(() => expect(within(going).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['AAaravHost', 'DDev']));
    expect(await screen.findByRole('button', { name: 'Ask for a seat' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open group chat' })).not.toBeInTheDocument();
  });

  it('with nobody else in it, says the ride will be cancelled', async () => {
    const { user } = renderApp({ path: '/rides/ride3' });
    await user.click(await screen.findByRole('button', { name: 'Leave ride' }));
    const sheet = screen.getByRole('dialog', { name: 'Leave this ride?' });
    expect(sheet).toHaveTextContent('Nobody else is in this ride, so it will be cancelled.');
    await user.click(within(sheet).getByRole('button', { name: 'Leave and cancel ride' }));
    expect(await within(screen.getByRole('status')).findByText('Ride cancelled')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Ride cancelled' })).toBeDisabled();
  });
});
