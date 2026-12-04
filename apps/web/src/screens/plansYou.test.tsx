import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../api/mock';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

describe('Plans', () => {
  it('merges my rides and matches by start time; a row opens its page, its chat button the group chat', async () => {
    renderApp({ path: '/plans' });
    // My Cricket (in 3 days, 4 PM) comes before my DLF ride (in 3 days, 6 PM).
    const next = await screen.findByRole('region', { name: 'Next up' });
    expect(within(next).getByRole('heading', { name: 'Cricket' })).toBeInTheDocument();
    expect(next).toHaveTextContent('5 of 8');
    expect(next).toHaveTextContent('You organize');
    expect(within(next).getByRole('link', { name: 'Open game' })).toHaveAttribute('href', '/games/m3');
    expect(within(next).getByRole('link', { name: /^Group chat/ })).toHaveAttribute('href', '/games/m3/chat');

    const ride = screen.getByRole('link', { name: /DLF Mall of India/ });
    expect(ride).toHaveAttribute('href', '/rides/ride3');
    expect(ride).toHaveTextContent('You host');
    expect(document.querySelector('a[href="/rides/ride3/chat"]')).not.toBeNull();
    expect(screen.queryByText(/Badminton|IGI Airport/)).not.toBeInTheDocument(); // not in them
    expect(screen.queryByRole('button', { name: /Options for/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/plans/"]')).toBeNull();
  });

  it('shows a match I was accepted into, opening its game page', async () => {
    const api = createMockApi({ signedIn: true });
    api.sports.mine = async () => [{
      id: 'm1', sport: 'Badminton', startsAt: new Date(Date.now() + 86_400_000 * 9).toISOString(), playersTotal: 4, playersIn: 4,
      status: 'full', organizer: { name: 'Aarav' }, members: [{ name: 'Aarav', isOrganizer: true, isMe: false }, { name: 'Kabir', isOrganizer: false, isMe: true }],
      guests: 2, isMine: false, myRequest: 'accepted', conversationId: 'dm_x', inGroupChat: true,
    }];
    renderApp({ path: '/plans', api });
    const row = await screen.findByRole('link', { name: /Badminton/ });
    expect(row).toHaveAttribute('href', '/games/m1');
    expect(row).toHaveTextContent("You're playing");
  });

  it("shows a ride I'm riding in, opening its page, with its group chat", async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: (rows) => [...rows, { id: 'sr_me', rideId: 'ride1', riderId: 'a_me', status: 'accepted' }],
      conversations: (rows) => [...rows, { id: 'dm_igi', subject: { kind: 'ride', rideId: 'ride1' }, starterId: 'a_me', ownerId: 'a_451', createdAt: new Date().toISOString(), readCount: {} }],
    });
    renderApp({ path: '/plans', api });
    // The IGI ride (in 2 days) is next up now.
    const next = await screen.findByRole('region', { name: 'Next up' });
    expect(within(next).getByRole('heading', { name: 'IGI Airport, T3' })).toBeInTheDocument();
    expect(next).toHaveTextContent('3 of 4 seats');
    expect(next).toHaveTextContent("You're in");
    expect(within(next).getByRole('link', { name: 'Open ride' })).toHaveAttribute('href', '/rides/ride1');
    expect(within(next).getByRole('link', { name: /^Group chat/ })).toHaveAttribute('href', '/rides/ride1/chat');
  });

  it('drops a ride I left', async () => {
    const api = createMockApi({
      signedIn: true,
      seatRequests: (rows) => [...rows, { id: 'sr_me', rideId: 'ride1', riderId: 'a_me', status: 'accepted' }],
      conversations: (rows) => [...rows, { id: 'dm_igi', subject: { kind: 'ride', rideId: 'ride1' }, starterId: 'a_me', ownerId: 'a_451', createdAt: new Date().toISOString(), readCount: {} }],
    });
    const { user, router } = renderApp({ path: '/plans', api });
    expect(await screen.findByRole('heading', { name: 'IGI Airport, T3' })).toBeInTheDocument();

    await act(() => router.navigate('/rides/ride1'));
    await user.click(await screen.findByRole('button', { name: 'Leave ride' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Leave this ride?' })).getByRole('button', { name: 'Leave ride' }));
    expect(await screen.findByText('You left the ride')).toBeInTheDocument();

    await act(() => router.navigate('/plans'));
    const next = await screen.findByRole('region', { name: 'Next up' });
    await waitFor(() => expect(within(next).getByRole('heading', { name: 'Cricket' })).toBeInTheDocument());
    expect(screen.queryByText(/IGI Airport/)).not.toBeInTheDocument();
  });

  it('the old group chat route is gone', async () => {
    renderApp({ path: '/plans/plan_ride1' });
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('log', { name: 'Messages' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
  });
});

describe('You', () => {
  it('never shows the email, explains the enrollment number, and toggles visibility', async () => {
    const { user } = renderApp({ path: '/you' });
    expect(await screen.findByText('Your Bennett email')).toBeInTheDocument();
    expect(screen.getByText(/Never stored in full, never shown to anyone/)).toBeInTheDocument();
    expect(screen.getByText(/anyone who sees\s+this number can work out your college email/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
    const preview = (text: string) => screen.getByText((_, el) => el?.textContent === text);
    expect(preview('As Kabir · BBA (Hons) · 4th year')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Photo' })).not.toBeInTheDocument();
    expect(screen.getByText('Verified Bennett student')).toBeInTheDocument();
    expect(screen.queryByText(/simulated/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Course' }));
    expect(preview('As Kabir · 4th year')).toBeInTheDocument();
  });

  it('links to my posts and my saved posts with their summaries; no Blocked row', async () => {
    renderApp({ path: '/you' });
    expect(await screen.findByRole('link', { name: /1 post · 1 anonymous/ })).toHaveAttribute('href', '/you/posts');
    expect(screen.getByRole('link', { name: /Only you can see which anonymous posts are yours/ })).toHaveAttribute('href', '/you/posts');
    expect(await screen.findByRole('link', { name: /0 saved posts/ })).toHaveAttribute('href', '/you/saved');
    expect(screen.queryByRole('button', { name: /Blocked/ })).not.toBeInTheDocument();
  });

  it('opens Your posts as a page with only my posts, and back returns to You', async () => {
    const { user, router } = renderApp({ path: '/you' });
    await user.click(await screen.findByRole('link', { name: /1 post · 1 anonymous/ }));
    expect(router.state.location.pathname).toBe('/you/posts');
    expect(await screen.findByRole('heading', { level: 1, name: 'Your posts' })).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Your posts' });
    const cards = within(list).getAllByRole('article');
    expect(cards).toHaveLength(1);
    expect(within(cards[0]!).getByRole('link', { name: /geyser in B-block/ })).toHaveAttribute('href', '/post/p3');
    // The normal post card: save, share and (mine) options.
    expect(within(cards[0]!).getByRole('button', { name: 'Save post' })).toBeInTheDocument();
    expect(within(cards[0]!).getByRole('button', { name: 'Share post' })).toBeInTheDocument();
    expect(within(cards[0]!).getByRole('button', { name: 'Post options' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(router.state.location.pathname).toBe('/you');
    expect(await screen.findByText('Shown with your name')).toBeInTheDocument();
  });

  it('opens Saved as a page with my saved posts, most recently saved first', async () => {
    const api = createMockApi({ signedIn: true });
    await api.feed.setSaved('p5', true);
    await api.feed.setSaved('p2', true);
    const { user, router } = renderApp({ path: '/you', api });
    await user.click(await screen.findByRole('link', { name: /2 saved posts/ }));
    expect(router.state.location.pathname).toBe('/you/saved');
    const list = await screen.findByRole('list', { name: 'Saved' });
    const cards = within(list).getAllByRole('article');
    expect(cards.map((c) => within(c).getAllByRole('link')[0]!.getAttribute('href'))).toEqual(['/post/p2', '/post/p5']);
    expect(within(list).getAllByRole('button', { name: 'Save post', pressed: true })).toHaveLength(2);
    expect(screen.queryByText('Nothing saved yet.')).not.toBeInTheDocument();
  });

  it('shows empty states, and back goes to You when opened directly', async () => {
    const { user, router } = renderApp({ path: '/you/saved' });
    expect(await screen.findByText('Nothing saved yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(router.state.location.pathname).toBe('/you');

    const api = createMockApi({ signedIn: true });
    api.feed.mine = async () => [];
    renderApp({ path: '/you/posts', api });
    expect(await screen.findByText("You haven't posted yet.")).toBeInTheDocument();
  });

  it('shows a staff account as a verified Bennett account, with no course, enrollment number or staff label', async () => {
    renderApp({ path: '/you', api: mockApiWithAuth({ getMe: async () => staffMe }) });
    expect(await screen.findByText('Verified Bennett account')).toBeInTheDocument();
    expect(screen.queryByText(/staff|faculty/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Buy & Sell/)).not.toBeInTheDocument();
  });

  describe('Notifications', () => {
    const ALL_ON = { replies: true, upvotes: true, polls: true, messages: true, plans: true, lostFound: true };

    it('shows a switch per kind (all on by default) and the 7-day note', async () => {
      renderApp({ path: '/you' });
      for (const name of ['Replies', 'Upvotes', 'Polls', 'Messages and group chats', 'Rides & sports', 'Lost & Found']) {
        expect(await screen.findByRole('switch', { name })).toHaveAttribute('aria-checked', 'true');
      }
      expect(screen.getByText('Notifications are cleared after 7 days.')).toBeInTheDocument();
    });

    it.each([
      ['Replies', 'replies'], ['Upvotes', 'upvotes'], ['Polls', 'polls'], ['Messages and group chats', 'messages'],
      ['Rides & sports', 'plans'], ['Lost & Found', 'lostFound'],
    ])('%s sends { %s: false } and stays off', async (name, key) => {
      const api = createMockApi({ signedIn: true });
      const update = vi.spyOn(api.me, 'updateNotificationSettings');
      const { user } = renderApp({ path: '/you', api });
      await user.click(await screen.findByRole('switch', { name }));
      expect(update).toHaveBeenCalledExactlyOnceWith({ [key]: false });
      await waitFor(() => expect(screen.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'false'));
      expect(await api.me.notificationSettings()).toEqual({ ...ALL_ON, [key]: false });
    });

    it('flips at once, then rolls back with a toast when the server says no', async () => {
      const api = createMockApi({ signedIn: true });
      let fail!: (e: Error) => void;
      api.me.updateNotificationSettings = () => new Promise((_, reject) => { fail = reject; });
      const { user } = renderApp({ path: '/you', api });
      const upvotes = await screen.findByRole('switch', { name: 'Upvotes' });
      await user.click(upvotes);
      expect(upvotes).toHaveAttribute('aria-checked', 'false'); // optimistic
      await act(async () => fail(new Error('nope')));
      await waitFor(() => expect(screen.getByRole('switch', { name: 'Upvotes' })).toHaveAttribute('aria-checked', 'true'));
      expect(await screen.findByText("Couldn't change that. Try again.")).toBeInTheDocument();
    });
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
