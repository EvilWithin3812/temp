import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { renderApp } from '../test/render';

describe('Plans → Messages', () => {
  it('switches tabs and keeps the tab in the URL', async () => {
    const { user, router } = renderApp({ path: '/plans' });
    await screen.findByRole('region', { name: 'Next up' });
    await user.click(screen.getByRole('radio', { name: /^Messages/ }));
    expect(router.state.location.search).toBe('?tab=messages');
    expect(await screen.findByRole('list', { name: 'Conversations' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /^Plans/ }));
    expect(router.state.location.search).toBe('');
    expect(await screen.findByRole('region', { name: 'Next up' })).toBeInTheDocument();
  });

  it("lists the seeded DM with the buyer's name, enrollment, listing and unread count", async () => {
    renderApp({ path: '/plans?tab=messages' });
    expect(await screen.findByRole('radio', { name: /^Messages/ })).toHaveAttribute('aria-checked', 'true');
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
    expect(await screen.findByText('No messages yet. Chats with sellers, hosts, organizers and Lost & Found posters show up here.')).toBeInTheDocument();
  });
});

describe('Plans: ride group chats', () => {
  const chatButton = (rideId: string) => {
    const a = document.querySelector<HTMLElement>(`a[href="/rides/${rideId}/chat"]`);
    if (!a) throw new Error(`no chat button for ${rideId}`);
    return a;
  };

  it("each ride I'm in has its group chat button with unread; Messages lists people only", async () => {
    const { user } = renderApp({ path: '/plans' });
    const cyberHub = await screen.findByRole('link', { name: /Cyber Hub, Gurugram/ });
    expect(cyberHub).toHaveAttribute('href', '/rides/ride6');
    expect(cyberHub).toHaveTextContent("You're in");
    await waitFor(() => expect(chatButton('ride6')).toHaveAccessibleName('Group chat, 1 unread'));
    expect(chatButton('ride5')).toHaveAccessibleName('Group chat');
    expect(screen.getByRole('radio', { name: /^Plans/ })).toHaveTextContent('1');

    await user.click(screen.getByRole('radio', { name: /^Messages/ }));
    const list = await screen.findByRole('list', { name: 'Conversations' });
    expect(list.querySelector('a[href^="/rides/"], a[href^="/games/"]')).toBeNull();
    expect(screen.getByText('3 unread messages')).toBeInTheDocument();
  });

  it("a group chat whose ride is no longer in Plans doesn't count toward the Plans tab or nav badge", async () => {
    const api = createMockApi({ signedIn: true });
    const mine = api.rides.mine;
    // The Cyber Hub ride (Meera's unread message) has dropped off Plans; its chat is still listed.
    api.rides.mine = async () => (await mine()).filter((r) => r.id !== 'ride6');
    renderApp({ path: '/plans', api });
    await screen.findByRole('region', { name: 'Next up' });
    expect(document.querySelector('a[href="/rides/ride6/chat"]')).toBeNull();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    // 3 DMs only: no "1" on Plans with no row to clear it.
    expect(await within(nav).findByRole('link', { name: 'Plans, 3 unread' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Plans/ })).not.toHaveTextContent(/\d/);
  });

  it('opening a group chat clears its unread count', async () => {
    const { user, router } = renderApp({ path: '/plans' });
    await user.click(await waitFor(() => {
      const a = chatButton('ride6');
      expect(a).toHaveAccessibleName('Group chat, 1 unread');
      return a;
    }));
    expect(router.state.location.pathname).toBe('/rides/ride6/chat');
    await screen.findByText('You joined');
    await act(() => router.navigate('/plans'));
    await waitFor(() => expect(chatButton('ride6')).toHaveAccessibleName('Group chat'));
  });

  it('still lists the DMs if the group chats fail to load', async () => {
    const api = createMockApi({ signedIn: true });
    api.rides.chats = async () => { throw new Error('down'); };
    renderApp({ path: '/plans?tab=messages', api });
    const list = await screen.findByRole('list', { name: 'Conversations' });
    expect(within(list).getByRole('link', { name: /Study lamp/ })).toBeInTheDocument();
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
    expect(screen.getByText('Meet on campus and pay in person. Cirxle never handles payments.')).toBeInTheDocument();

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

describe('Plans: game group chats', () => {
  it('my game has its group chat button with unread; opening it clears the count', async () => {
    const api = createMockApi({
      signedIn: true,
      matchChat: (rows) => [...rows, { id: 'mc_new', matchId: 'm3', authorId: 'a_118', kind: 'text', text: 'Pads too?', sentAt: new Date().toISOString() }],
    });
    const { user, router } = renderApp({ path: '/plans', api });
    const next = await screen.findByRole('region', { name: 'Next up' });
    const chat = await within(next).findByRole('link', { name: 'Group chat, 1 unread' });
    expect(chat).toHaveAttribute('href', '/games/m3/chat');
    expect(await screen.findByRole('link', { name: 'Plans, 5 unread' })).toBeInTheDocument();

    await user.click(chat);
    expect(router.state.location.pathname).toBe('/games/m3/chat');
    await screen.findByText('Pads too?');
    await act(() => router.navigate('/plans'));
    expect(await within(await screen.findByRole('region', { name: 'Next up' })).findByRole('link', { name: 'Group chat' })).toHaveAttribute('href', '/games/m3/chat');
  });
});
