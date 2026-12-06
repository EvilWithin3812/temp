import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import type { ConversationRow, RideRow, SeatRequestRow } from '../api/mock/seed';
import { renderApp } from '../test/render';

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;
const banner = () => screen.getByRole('region', { name: 'Seat request' });
const strip = () => screen.getByRole('region', { name: 'Ride' });
const withRide = (rideId: string, patch: Partial<RideRow>) => (rows: RideRow[]) =>
  rows.map((r) => (r.id === rideId ? { ...r, ...patch } : r));
const plusRequests = (...extra: SeatRequestRow[]) => (rows: SeatRequestRow[]) => [...rows, ...extra];
const rideConversation = (id: string, rideId: string, starterId: string, ownerId: string): ConversationRow =>
  ({ id, subject: { kind: 'ride', rideId }, starterId, ownerId, createdAt: new Date().toISOString(), readCount: {} });

describe('Ride DM: owner', () => {
  it("shows Riya's seat request on my DLF ride; Accept takes a seat (1 → 2 taken)", async () => {
    const { user } = renderApp({ path: '/messages/dm3' });
    expect(await screen.findByRole('heading', { name: 'Riya' })).toBeInTheDocument();
    expect(strip()).toHaveTextContent('DLF Mall of India');
    expect(strip()).toHaveTextContent('3 seats left');
    expect(strip()).toHaveTextContent('Your ride');
    const log = screen.getByRole('log', { name: 'Messages' });
    expect(await within(log).findByText("Hi! Can I take a seat? I'll split the fare.")).toBeInTheDocument();

    expect(banner()).toHaveTextContent('Riya asked for a seat');
    expect(within(banner()).getByRole('button', { name: 'Decline' })).toBeInTheDocument();
    await user.click(within(banner()).getByRole('button', { name: 'Accept' }));

    await waitFor(() => expect(banner()).toHaveTextContent('You accepted Riya'));
    expect(within(banner()).queryByRole('button')).not.toBeInTheDocument();
    await waitFor(() => expect(strip()).toHaveTextContent('2 seats left'));
    // Still an open ride: we keep chatting.
    expect(screen.getByLabelText('Message')).toBeInTheDocument();
  });

  it('Decline answers the request without taking a seat', async () => {
    const { user } = renderApp({ path: '/messages/dm3' });
    await user.click(within(await screen.findByRole('region', { name: 'Seat request' })).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(banner()).toHaveTextContent('You declined Riya'));
    expect(strip()).toHaveTextContent('3 seats left');
  });

  it('taking the last seat fills the ride; the other waiting rider is declined and their DM goes read-only', async () => {
    const api = createMockApi({
      signedIn: true,
      rides: withRide('ride3', { seatsTotal: 2 }),
      seatRequests: plusRequests({ id: 'sr_dev', rideId: 'ride3', riderId: 'a_118', status: 'requested' }),
      conversations: (rows) => [...rows, rideConversation('dm_dev', 'ride3', 'a_118', 'a_me')],
    });
    const { user, router } = renderApp({ path: '/messages/dm3', api });
    await user.click(within(await screen.findByRole('region', { name: 'Seat request' })).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(strip()).toHaveTextContent('No seats left'));
    // Riya is in: we can still write.
    expect(screen.getByLabelText('Message')).toBeInTheDocument();

    await act(() => router.navigate('/messages/dm_dev'));
    expect(await screen.findByRole('heading', { name: 'Dev' })).toBeInTheDocument();
    await waitFor(() => expect(banner()).toHaveTextContent('The ride filled up before you answered Dev'));
    expect(screen.getByText('This ride is full. Only riders in it can message.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
  });

  it('says when a rider left my ride, with no actions', async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_dev', rideId: 'ride3', riderId: 'a_118', status: 'left' }),
      conversations: (rows) => [...rows, rideConversation('dm_dev', 'ride3', 'a_118', 'a_me')],
    });
    renderApp({ path: '/messages/dm_dev', api });
    const b = await screen.findByRole('region', { name: 'Seat request' });
    expect(b).toHaveTextContent('Dev left the ride');
    expect(within(b).queryByRole('button')).not.toBeInTheDocument();
    expect(strip()).toHaveTextContent('3 seats left');
  });

  it('shows the first name only: no enrollment number, no verified check, no email', async () => {
    renderApp({ path: '/messages/dm3' });
    await within(await screen.findByRole('log', { name: 'Messages' })).findByText("Hi! Can I take a seat? I'll split the fare.");
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
    expect(screen.queryByRole('img', { name: 'Verified student' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cirxle never handles payments/)).not.toBeInTheDocument();
  });
});

describe('Ride DM: rider', () => {
  it('shows the pending request, says hi, withdraws and asks again', async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.rides.requestSeat('ride1');
    const { user } = renderApp({ path: `/messages/${conversationId}`, api });

    expect(await screen.findByRole('heading', { name: 'Aarav' })).toBeInTheDocument();
    expect(strip()).toHaveTextContent('IGI Airport, T3');
    expect(strip()).toHaveTextContent('2 seats left');
    expect(strip()).toHaveTextContent('Rider');
    expect(await screen.findByText(/^Say hi to Aarav about the ride to IGI Airport, T3 on /)).toBeInTheDocument();

    expect(banner()).toHaveTextContent('Request sent · waiting for Aarav');
    await user.click(within(banner()).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(banner()).toHaveTextContent('You withdrew your request'));

    await user.click(within(banner()).getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(banner()).toHaveTextContent('Request sent · waiting for Aarav'));
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
  });

  it("sees You're in once accepted", async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'accepted' }),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
    });
    renderApp({ path: '/messages/dm_me', api });
    expect(await screen.findByRole('region', { name: 'Seat request' })).toHaveTextContent("You're in");
    expect(strip()).toHaveTextContent('1 seat left');
    expect(screen.getByLabelText('Message')).toBeInTheDocument();
  });

  it('Leave ride from the banner: confirm, toast, the seat frees up, then Ask again', async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'accepted' }),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
    });
    const { user } = renderApp({ path: '/messages/dm_me', api });
    const b = await screen.findByRole('region', { name: 'Seat request' });
    expect(b).toHaveTextContent("You're in");
    await user.click(within(b).getByRole('button', { name: 'Leave ride' }));

    const sheet = screen.getByRole('dialog', { name: 'Leave this ride?' });
    expect(sheet).toHaveTextContent('Your seat goes back to Meera.');
    await user.click(within(sheet).getByRole('button', { name: 'Leave ride' }));

    expect(await screen.findByText('You left the ride')).toBeInTheDocument();
    await waitFor(() => expect(banner()).toHaveTextContent('You left this ride'));
    await waitFor(() => expect(strip()).toHaveTextContent('2 seats left'));
    expect(within(banner()).queryByRole('button', { name: 'Leave ride' })).not.toBeInTheDocument();
    // Still open, so we keep chatting and I can ask again.
    expect(screen.getByLabelText('Message')).toBeInTheDocument();
    await user.click(within(banner()).getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(banner()).toHaveTextContent('Request sent · waiting for Meera'));
  });

  it('Stay keeps me in the ride', async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'accepted' }),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
    });
    const { user } = renderApp({ path: '/messages/dm_me', api });
    await user.click(within(await screen.findByRole('region', { name: 'Seat request' })).getByRole('button', { name: 'Leave ride' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Leave this ride?' })).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Leave this ride?' })).not.toBeInTheDocument());
    expect(banner()).toHaveTextContent("You're in");
    expect((await api.rides.get('ride2')).myRequest).toBe('accepted');
  });

  it("says when the owner couldn't take me, and offers Ask again while open", async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'declined' }),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
    });
    renderApp({ path: '/messages/dm_me', api });
    const b = await screen.findByRole('region', { name: 'Seat request' });
    expect(b).toHaveTextContent("Meera couldn't take you this time");
    expect(within(b).getByRole('button', { name: 'Ask again' })).toBeInTheDocument();
  });

  it('auto-declined because the ride filled: says so, no Ask again, and the composer is read-only', async () => {
    const api = createMockApi({
      signedIn: true,
      rides: withRide('ride2', { seatsTotal: 2, status: 'full' }),
      seatRequests: plusRequests(
        { id: 'sr_dev', rideId: 'ride2', riderId: 'a_118', status: 'accepted' },
        { id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'declined', declinedBecauseFull: true },
      ),
      conversations: (rows) => [...rows, rideConversation('dm_me', 'ride2', 'a_me', 'a_213')],
    });
    renderApp({ path: '/messages/dm_me', api });
    const b = await screen.findByRole('region', { name: 'Seat request' });
    expect(b).toHaveTextContent('This ride filled up before Meera could reply.');
    expect(within(b).queryByRole('button')).not.toBeInTheDocument();
    expect(strip()).toHaveTextContent('No seats left');
    expect(screen.getByText('This ride is full. Only riders in it can message.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
  });

  it('updates live while open: the owner accepting shows up without a reload', async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.rides.requestSeat('ride1');
    const { queryClient } = renderApp({ path: `/messages/${conversationId}`, api });
    expect(await screen.findByRole('region', { name: 'Seat request' })).toHaveTextContent('Request sent · waiting for Aarav');
    // Aarav accepts on his side; the next poll of the DM brings it in.
    const before = await api.messages.get(conversationId);
    if (before.subject.kind !== 'ride') throw new Error('expected a ride DM');
    const accepted = { ...before, subject: { ...before.subject, seatsTaken: 3, request: { ...before.subject.request!, status: 'accepted' as const } } };
    api.messages.get = async () => accepted;
    await act(() => queryClient.invalidateQueries({ queryKey: ['conversation', conversationId] }));
    await waitFor(() => expect(banner()).toHaveTextContent("You're in"));
    expect(strip()).toHaveTextContent('1 seat left');
  });
});

describe('Messages list with a ride DM', () => {
  it('shows destination and time with the first name only', async () => {
    renderApp({ path: '/plans?tab=messages' });
    // Riya is waiting for my answer: a request, on top.
    const list = await screen.findByRole('list', { name: 'Requests' });
    const ride = within(list).getByRole('link', { name: /Riya.*DLF Mall of India/ });
    expect(ride).toHaveTextContent('Wants a seat');
    expect(ride).toHaveTextContent('Riya');
    expect(ride).toHaveTextContent(/DLF Mall of India · .* 6:00 PM/);
    expect(ride).toHaveTextContent("Hi! Can I take a seat? I'll split the fare.");
    expect(ride).toHaveAttribute('href', '/messages/dm3');
    expect(ride.textContent).not.toMatch(ENROLLMENT);
    expect(within(ride).getByLabelText('1 unread')).toBeInTheDocument();
    expect(within(ride).queryByText('Full')).not.toBeInTheDocument();
  });

  it('tags a full ride with Full', async () => {
    const api = createMockApi({ signedIn: true, rides: withRide('ride3', { status: 'full', seatsTotal: 1 }) });
    renderApp({ path: '/plans?tab=messages', api });
    const ride = within(await screen.findByRole('list', { name: 'Requests' })).getByRole('link', { name: /Riya.*DLF Mall of India/ });
    expect(within(ride).getByText('Full')).toBeInTheDocument();
  });
});

describe('Ride DM: the host left', () => {
  /** I asked Aarav for a seat on ride2; he was its host, then left, so Meera is the host now. */
  const afterHostLeft = () => createMockApi({
    signedIn: true,
    seatRequests: plusRequests({ id: 'sr_me', rideId: 'ride2', riderId: 'a_me', status: 'declined', declinedBecauseHostLeft: true }),
    conversations: (rows) => [...rows, rideConversation('dm_old', 'ride2', 'a_me', 'a_451')],
  });

  it('says so, goes read-only, and asking the new host opens a new DM with them', async () => {
    const { user, router } = renderApp({ path: '/messages/dm_old', api: afterHostLeft() });
    expect(await screen.findByRole('heading', { name: 'Aarav' })).toBeInTheDocument();
    expect(banner()).toHaveTextContent('The host left this ride. Ask the new host for a seat.');
    expect(screen.getByText('The host left this ride, so this chat is read-only.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();

    await user.click(within(banner()).getByRole('button', { name: 'Ask the new host' }));
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/messages/dm_old'));
    expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/);
    expect(await screen.findByRole('heading', { name: 'Meera' })).toBeInTheDocument();
    await waitFor(() => expect(banner()).toHaveTextContent('Request sent · waiting for Meera'));
  });
});
