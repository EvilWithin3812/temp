import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { renderApp } from '../test/render';

describe('Plans → Messages', () => {
  it('switches tabs and keeps the tab in the URL', async () => {
    const { user, router } = renderApp({ path: '/plans' });
    await screen.findByRole('region', { name: 'Next up' });
    await user.click(screen.getByRole('radio', { name: 'Messages' }));
    expect(router.state.location.search).toBe('?tab=messages');
    expect(await screen.findByRole('list', { name: 'Conversations' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Plans' }));
    expect(router.state.location.search).toBe('');
    expect(await screen.findByRole('region', { name: 'Next up' })).toBeInTheDocument();
  });

  it("lists the seeded DM with the buyer's name, enrollment, listing and unread count", async () => {
    renderApp({ path: '/plans?tab=messages' });
    expect(await screen.findByRole('radio', { name: 'Messages' })).toHaveAttribute('aria-checked', 'true');
    const list = await screen.findByRole('list', { name: 'Conversations' });
    const row = within(list).getByRole('link', { name: /Study lamp/ });
    expect(row).toHaveTextContent('E24BBAU0332');
    expect(within(row).getByRole('img', { name: 'Verified student' })).toBeInTheDocument();
    expect(row).toHaveTextContent('Study lamp + extension board · ₹350');
    expect(row).toHaveTextContent('Could I pick it up from B-block tonight?');
    expect(within(row).getByLabelText('1 unread')).toBeInTheDocument();
    expect(row).toHaveAttribute('href', '/messages/dm1');
  });

  it('counts DM and group chat unread in the nav Plans badge', async () => {
    renderApp({ path: '/plans?tab=messages' });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    // 1 Buy & Sell + 1 Sports + 1 ride DM, and Meera's message in the Cyber Hub group chat.
    expect(await within(nav).findByRole('link', { name: 'Plans, 4 unread' })).toBeInTheDocument();
  });

  it('shows an empty state when there are no conversations', async () => {
    const api = createMockApi({ signedIn: true });
    api.messages.list = async () => [];
    api.rides.chats = async () => [];
    api.sports.chats = async () => [];
    renderApp({ path: '/plans?tab=messages', api });
    expect(await screen.findByText('No messages yet. Ask for a seat in Rides, message a seller in Buy & Sell, or join a match in Sports.')).toBeInTheDocument();
  });
});

describe('Plans → Messages: ride group chats', () => {
  /** A group chat's row (a ride DM about the same ride has the same destination). */
  const groupRow = (list: HTMLElement, rideId: string) => {
    const row = list.querySelector<HTMLElement>(`a[href="/rides/${rideId}/chat"]`);
    if (!row) throw new Error(`no group row for ${rideId}`);
    return row;
  };

  it('lists group chats with the DMs by latest activity, with a Group label, the last line and unread', async () => {
    renderApp({ path: '/plans?tab=messages' });
    const list = await screen.findByRole('list', { name: 'Conversations' });
    const group = await waitFor(() => groupRow(list, 'ride6'));
    expect(group).toHaveTextContent('Cyber Hub, Gurugram');
    expect(group).toHaveTextContent('Group');
    expect(group).toHaveTextContent('2 people');
    expect(group).toHaveTextContent('Meera: Cab is booked, about 300 each.');
    expect(within(group).getByLabelText('1 unread')).toBeInTheDocument();
    const mine = groupRow(list, 'ride5');
    expect(mine).toHaveTextContent('You: Sure, works for me.');
    expect(within(mine).queryByLabelText(/unread/)).not.toBeInTheDocument();
    // Newest first: the ride DM (15 min), the lamp DM (25 min), Cricket (40 min), the Cyber Hub chat (50 min), my Cricket game chat (2 h), my Noida chat (3 h).
    const hrefs = within(list).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs.slice(0, 4)).toEqual(['/messages/dm3', '/messages/dm1', '/messages/dm2', '/rides/ride6/chat']);
    expect(hrefs.indexOf('/games/m3/chat')).toBeGreaterThan(hrefs.indexOf('/rides/ride6/chat'));
    expect(hrefs.indexOf('/rides/ride5/chat')).toBeGreaterThan(hrefs.indexOf('/games/m3/chat'));
    expect(screen.getByText('8 conversations · 4 unread messages')).toBeInTheDocument();
  });

  it('opening a group chat clears its unread badge', async () => {
    const { user, router } = renderApp({ path: '/plans?tab=messages' });
    await user.click(await waitFor(() => groupRow(screen.getByRole('list', { name: 'Conversations' }), 'ride6')));
    expect(router.state.location.pathname).toBe('/rides/ride6/chat');
    await screen.findByText('You joined');
    await act(() => router.navigate('/plans?tab=messages'));
    await waitFor(() => expect(within(groupRow(screen.getByRole('list', { name: 'Conversations' }), 'ride6')).queryByLabelText(/unread/)).not.toBeInTheDocument());
  });

  it('still lists the DMs if the group chats fail to load', async () => {
    const api = createMockApi({ signedIn: true });
    api.rides.chats = async () => { throw new Error('down'); };
    renderApp({ path: '/plans?tab=messages', api });
    const list = await screen.findByRole('list', { name: 'Conversations' });
    expect(within(list).getByRole('link', { name: /Study lamp/ })).toBeInTheDocument();
    expect(list.querySelector('a[href^="/rides/"]')).toBeNull();
  });
});

describe('DM screen', () => {
  it('shows the other side, the listing strip, and sends a message', async () => {
    const { user } = renderApp({ path: '/messages/dm1' });
    expect(await screen.findByRole('heading', { name: 'Riya' })).toBeInTheDocument();
    expect(screen.getByText('E24BBAU0332')).toBeInTheDocument();
    const strip = screen.getByRole('region', { name: 'Listing' });
    expect(strip).toHaveTextContent('Study lamp + extension board');
    expect(strip).toHaveTextContent('₹350');
    expect(strip).toHaveTextContent('Selling');
    expect(within(strip).queryByText('SOLD')).not.toBeInTheDocument();
    expect(screen.getByText('Meet on campus and pay in person. Circle never handles payments.')).toBeInTheDocument();

    const log = screen.getByRole('log', { name: 'Messages' });
    expect(await within(log).findByText('Could I pick it up from B-block tonight?')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Message'), 'Yes, after 8 works');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await within(log).findByText('Yes, after 8 works')).toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toHaveValue('');
  });

  it('opening the DM clears its unread count', async () => {
    const { user } = renderApp({ path: '/messages/dm1' });
    await within(await screen.findByRole('log', { name: 'Messages' })).findByText('Could I pick it up from B-block tonight?');
    await user.click(screen.getByRole('button', { name: 'Back to Messages' }));
    const row = within(await screen.findByRole('list', { name: 'Conversations' })).getByRole('link', { name: /Study lamp/ });
    expect(within(row).queryByLabelText(/unread/)).not.toBeInTheDocument();
  });

  it('limits the composer to the DM length', async () => {
    renderApp({ path: '/messages/dm1' });
    expect(await screen.findByLabelText('Message')).toHaveAttribute('maxLength', '1000');
  });

  it('shows the SOLD tag once the listing is sold', async () => {
    const api = createMockApi({ signedIn: true });
    await api.market.markSold('s5');
    renderApp({ path: '/messages/dm1', api });
    const strip = await screen.findByRole('region', { name: 'Listing' });
    expect(within(strip).getByText('SOLD')).toBeInTheDocument();
  });

  it('shows a friendly empty state for a missing conversation', async () => {
    renderApp({ path: '/messages/nope' });
    expect(await screen.findByText(/This conversation isn't available/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Messages' })).toHaveAttribute('href', '/plans?tab=messages');
  });
});

describe('Buy & Sell privacy', () => {
  const noEmail = () => expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);

  it('never renders an email on listings, the Messages list or a DM', async () => {
    const first = renderApp({ path: '/explore/sell' });
    await screen.findByRole('list', { name: 'Listings' });
    noEmail();
    first.unmount();

    const second = renderApp({ path: '/plans?tab=messages' });
    await screen.findByRole('list', { name: 'Conversations' });
    noEmail();
    second.unmount();

    renderApp({ path: '/messages/dm1' });
    await within(await screen.findByRole('log', { name: 'Messages' })).findByText('Could I pick it up from B-block tonight?');
    noEmail();
  });
});

describe('Plans → Messages: game group chats', () => {
  it('lists my game chat with a Group label, the last line and unread; opening it clears the badge', async () => {
    const api = createMockApi({
      signedIn: true,
      matchChat: (rows) => [...rows, { id: 'mc_new', matchId: 'm3', authorId: 'a_118', kind: 'text', text: 'Pads too?', sentAt: new Date().toISOString() }],
    });
    const { user, router } = renderApp({ path: '/plans?tab=messages', api });
    const list = await screen.findByRole('list', { name: 'Conversations' });
    const row = await waitFor(() => {
      const el = list.querySelector<HTMLElement>('a[href="/games/m3/chat"]');
      if (!el) throw new Error('no game row');
      return el;
    });
    expect(row).toHaveTextContent('Cricket');
    expect(row).toHaveTextContent('Group');
    expect(row).toHaveTextContent('2 people');
    expect(row).toHaveTextContent('Dev: Pads too?');
    expect(within(row).getByLabelText('1 unread')).toBeInTheDocument();
    // Newest activity: first in the list. The unread counts in the nav badge too.
    expect(within(list).getAllByRole('link')[0]).toBe(row);
    expect(await screen.findByRole('link', { name: 'Plans, 5 unread' })).toBeInTheDocument();

    await user.click(row);
    expect(router.state.location.pathname).toBe('/games/m3/chat');
    await screen.findByText('Pads too?');
    await act(() => router.navigate('/plans?tab=messages'));
    await waitFor(() => {
      const again = screen.getByRole('list', { name: 'Conversations' }).querySelector<HTMLElement>('a[href="/games/m3/chat"]');
      expect(again && within(again).queryByLabelText(/unread/)).toBeNull();
    });
  });
});
