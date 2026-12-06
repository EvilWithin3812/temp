import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

const card = (name: RegExp | string) => screen.findByRole('listitem', { name });

describe('Explore', () => {
  it('defaults to Rides and keeps the section in the URL', async () => {
    const { user, router } = renderApp({ path: '/explore' });
    const tabs = await screen.findByRole('navigation', { name: 'Explore sections' });
    expect(within(tabs).getByRole('link', { name: 'Rides' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('list', { name: 'Rides' })).toBeInTheDocument();

    await user.click(within(tabs).getByRole('link', { name: 'Buy & Sell' }));
    expect(router.state.location.pathname).toBe('/explore/sell');
    expect(within(tabs).getByRole('link', { name: 'Buy & Sell' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('list', { name: 'Listings' })).toBeInTheDocument();

    await user.click(within(tabs).getByRole('link', { name: 'Sports' }));
    expect(router.state.location.pathname).toBe('/explore/sports');
    await user.click(within(tabs).getByRole('link', { name: 'Lost & Found' }));
    expect(router.state.location.pathname).toBe('/explore/lost');
  });

  it('redirects an unknown section to Rides', async () => {
    const { router } = renderApp({ path: '/explore/hangouts' });
    await screen.findByRole('list', { name: 'Rides' });
    expect(router.state.location.pathname).toBe('/explore');
  });

  it('opens the create sheet for the current section', async () => {
    const { user } = renderApp({ path: '/explore/sell' });
    await user.click(await screen.findByRole('button', { name: 'Sell something' }));
    expect(screen.getByRole('dialog', { name: 'Sell something' })).toBeInTheDocument();
  });

  describe('Rides', () => {
    it('Ask for a seat files a request, opens the DM with the owner, and the card then shows Requested', async () => {
      const { user, router } = renderApp({ path: '/explore/rides' });
      const ride = await card(/IGI Airport, T3/);
      expect(within(ride).getByRole('img', { name: '2 of 4 seats taken' })).toBeInTheDocument();
      expect(within(ride).getByText('2 seats left')).toBeInTheDocument();
      await user.click(within(ride).getByRole('button', { name: 'Ask for a seat to IGI Airport, T3' }));
      await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
      const dm = router.state.location.pathname;
      expect(await screen.findByRole('region', { name: 'Seat request' })).toHaveTextContent('Request sent · waiting for Aarav');

      await act(() => router.navigate('/explore/rides'));
      const after = await card(/IGI Airport, T3/);
      expect(await within(after).findByRole('link', { name: 'Requested' })).toHaveAttribute('href', dm);
      expect(within(after).queryByRole('button', { name: /^Ask for a seat to/ })).not.toBeInTheDocument();
    });

    it('a full ride says All seats full and offers no way to contact the owner', async () => {
      renderApp({ path: '/explore/rides' });
      const ride = await card(/New Delhi Railway Stn/);
      expect(within(ride).getByText('No seats left')).toBeInTheDocument();
      expect(within(ride).getByText('Full')).toBeInTheDocument();
      expect(within(ride).getByRole('img', { name: '2 of 2 seats taken' })).toBeInTheDocument();
      expect(within(ride).queryAllByRole('button')).toHaveLength(0);
      // The only link is the card itself (to the detail), never a DM.
      expect(within(ride).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/rides/ride4']);
    });

    it('marks my own ride as Yours, linking to my seat requests', async () => {
      renderApp({ path: '/explore/rides' });
      const mine = await card(/DLF Mall of India/);
      expect(within(mine).getByText('3 seats left')).toBeInTheDocument();
      expect(within(mine).getByRole('link', { name: /^Yours/ })).toHaveAttribute('href', '/plans?tab=messages');
      expect(within(mine).queryByRole('button', { name: /^Ask for a seat to/ })).not.toBeInTheDocument();
    });

    it('never shows an enrollment number or email on a ride card', async () => {
      renderApp({ path: '/explore/rides' });
      const list = await screen.findByRole('list', { name: 'Rides' });
      expect(list.textContent).not.toMatch(/E\d{2}[A-Z]{4}\d{4}/);
      expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
    });

    it('opens ride detail from the card', async () => {
      const { user, router } = renderApp({ path: '/explore/rides' });
      await user.click(await screen.findByRole('link', { name: 'IGI Airport, T3' }));
      expect(router.state.location.pathname).toBe('/rides/ride1');
    });

    it('filters by destination', async () => {
      const { user } = renderApp({ path: '/explore/rides' });
      await screen.findByRole('list', { name: 'Rides' });
      await user.click(screen.getByRole('button', { name: 'Destination: Anywhere' }));
      await user.click(within(screen.getByRole('dialog', { name: 'Destination' })).getByRole('button', { name: 'Airport' }));
      expect(screen.queryByRole('dialog', { name: 'Destination' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Destination: Airport' })).toBeInTheDocument();
      const items = within(screen.getByRole('list', { name: 'Rides' })).getAllByRole('listitem');
      expect(items).toHaveLength(1);
      expect(items[0]).toHaveAccessibleName(/IGI Airport/);
    });

    it('notes that students handle the fare', async () => {
      renderApp({ path: '/explore/rides' });
      expect(await screen.findByText('You book the cab and split the fare. Cirxle never handles payments.')).toBeInTheDocument();
    });
  });

  describe('Buy & Sell', () => {
    it('saves a listing with the heart button', async () => {
      const { user } = renderApp({ path: '/explore/sell' });
      const item = await card('Keychron K2 keyboard, brown switches');
      const save = within(item).getByRole('button', { name: 'Save Keychron K2 keyboard, brown switches' });
      expect(save).toHaveAttribute('aria-pressed', 'false');
      await user.click(save);
      expect(save).toHaveAttribute('aria-pressed', 'true');
    });

    it('filters by category from the dropdown', async () => {
      const { user } = renderApp({ path: '/explore/sell' });
      await screen.findByRole('list', { name: 'Listings' });
      await user.click(screen.getByRole('button', { name: 'Category: Any category' }));
      await user.click(within(screen.getByRole('dialog', { name: 'Category' })).getByRole('button', { name: 'Books' }));
      const items = within(screen.getByRole('list', { name: 'Listings' })).getAllByRole('listitem');
      expect(items.length).toBeGreaterThan(0);
      expect(screen.queryByRole('listitem', { name: 'Keychron K2 keyboard, brown switches' })).not.toBeInTheDocument();
    });

    it("shows each seller's enrollment number with the verified check", async () => {
      renderApp({ path: '/explore/sell' });
      const item = await card('Keychron K2 keyboard, brown switches');
      expect(within(item).getByText('E22CSEU0451')).toBeInTheDocument();
      expect(within(item).getByRole('img', { name: 'Verified student' })).toBeInTheDocument();
      expect(within(item).getByText('₹3,200')).toBeInTheDocument();
      expect(within(item).queryByText(/anonymous/i)).not.toBeInTheDocument();
    });

    it('shows a listing\'s first photo as its cover, or a placeholder without photos', async () => {
      renderApp({ path: '/explore/sell' });
      const books = await card('DBMS + OS textbooks, set of two');
      expect(within(books).getByRole('img', { name: 'DBMS + OS textbooks, set of two' }).tagName).toBe('IMG');
      const lamp = await card('Study lamp + extension board');
      expect(within(lamp).getByRole('img', { name: 'Photo of study lamp + extension board' }).tagName).toBe('SPAN');
    });

    it('marks sold items and hides Message seller', async () => {
      renderApp({ path: '/explore/sell' });
      const item = await card('Mini fridge, 50 L');
      expect(within(item).getByText('SOLD')).toBeInTheDocument();
      expect(within(item).queryByRole('button', { name: 'Message seller' })).not.toBeInTheDocument();
    });

    it('hides listings sold more than 3 days ago', async () => {
      renderApp({ path: '/explore/sell' });
      await screen.findByRole('list', { name: 'Listings' });
      expect(screen.queryByRole('listitem', { name: 'Firefox cycle, 21 gears' })).not.toBeInTheDocument();
    });

    it('Message seller opens a private DM with the seller', async () => {
      const { user, router } = renderApp({ path: '/explore/sell' });
      const item = await card('Casio fx-991EX calculator');
      await user.click(within(item).getByRole('button', { name: 'Message seller' }));
      await screen.findByRole('log', { name: 'Messages' });
      expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/);
      expect(await screen.findByRole('heading', { name: 'Ishaan' })).toBeInTheDocument();
      expect(screen.getByText('E25CSEU0907')).toBeInTheDocument();
    });

    it('staff get a message instead of a DM (they have no enrollment number)', async () => {
      const { user, router } = renderApp({ path: '/explore/sell', api: mockApiWithAuth({ getMe: async () => staffMe }) });
      const item = await card('Casio fx-991EX calculator');
      await user.click(within(item).getByRole('button', { name: 'Message seller' }));
      expect(screen.getByRole('status')).toHaveTextContent('Buy & Sell is for students for now');
      expect(router.state.location.pathname).toBe('/explore/sell');
    });

    it('the seller marks their own listing sold after confirming', async () => {
      const { user } = renderApp({ path: '/explore/sell' });
      const item = await card('Study lamp + extension board');
      expect(within(item).queryByRole('button', { name: 'Message seller' })).not.toBeInTheDocument();
      await user.click(within(item).getByRole('button', { name: 'Mark as sold' }));
      const sheet = screen.getByRole('dialog', { name: 'Mark as sold?' });
      expect(sheet).toHaveTextContent('SOLD to buyers for 3 days');
      await user.click(within(sheet).getByRole('button', { name: 'Mark as sold' }));
      expect(await screen.findByText('Marked as sold')).toBeInTheDocument();
      const after = await card('Study lamp + extension board');
      expect(await within(after).findByText('SOLD')).toBeInTheDocument();
      expect(within(after).queryByRole('button', { name: 'Mark as sold' })).not.toBeInTheDocument();
    });

    it('"Not yet" keeps the listing active', async () => {
      const { user } = renderApp({ path: '/explore/sell' });
      const item = await card('Study lamp + extension board');
      await user.click(within(item).getByRole('button', { name: 'Mark as sold' }));
      await user.click(within(screen.getByRole('dialog', { name: 'Mark as sold?' })).getByRole('button', { name: 'Not yet' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(within(item).getByRole('button', { name: 'Mark as sold' })).toBeInTheDocument();
    });
  });

  describe('Sports', () => {
    const cards = async () => within(await screen.findByRole('list', { name: 'Games' })).getAllByRole('listitem');

    it("I'm in files a request, opens the DM with the organizer, and the card then shows Requested", async () => {
      const { user, router } = renderApp({ path: '/explore/sports' });
      const match = await card(/^Badminton/);
      expect(match).toHaveTextContent('Aarav · Indoor court 2');
      expect(within(match).getByText('Need 1')).toBeInTheDocument();
      await user.click(within(match).getByRole('button', { name: "I'm in" }));
      await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
      const dm = router.state.location.pathname;
      const banner = await screen.findByRole('region', { name: 'Join request' });
      expect(banner).toHaveTextContent('Request sent · waiting for Aarav');

      await act(() => router.navigate('/explore/sports'));
      const after = await card(/^Badminton/);
      expect(await within(after).findByRole('link', { name: 'Requested' })).toHaveAttribute('href', dm);
    });

    it("sorts the full match last and offers Message instead of I'm in", async () => {
      const { user, router } = renderApp({ path: '/explore/sports' });
      const list = await cards();
      expect(list.map((li) => li.getAttribute('aria-label')?.split(',')[0])).toEqual(['Badminton', 'Football', 'Cricket', 'Table tennis']);
      const full = list.at(-1)!;
      expect(within(full).getByText('Full')).toBeInTheDocument();
      expect(within(full).queryByRole('button', { name: "I'm in" })).not.toBeInTheDocument();
      await user.click(within(full).getByRole('button', { name: 'Message' }));
      await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
      expect(await screen.findByRole('heading', { name: 'Ishaan' })).toBeInTheDocument();
      // Full, not asked: no request banner, just the chat.
      expect(screen.queryByRole('region', { name: 'Join request' })).not.toBeInTheDocument();
    });

    it('marks my own match as Yours, linking to my requests', async () => {
      renderApp({ path: '/explore/sports' });
      const mine = await card(/^Cricket/);
      expect(within(mine).getByText('Need 3')).toBeInTheDocument();
      expect(within(mine).getByRole('link', { name: /^Yours/ })).toHaveAttribute('href', '/plans?tab=messages');
    });

    it("staff can play too: I'm in opens the DM (Sports needs no enrollment number)", async () => {
      const { user, router } = renderApp({ path: '/explore/sports', api: mockApiWithAuth({ getMe: async () => staffMe }) });
      const match = await card(/^Football/);
      await user.click(within(match).getByRole('button', { name: "I'm in" }));
      await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
      expect(await screen.findByRole('region', { name: 'Join request' })).toHaveTextContent('Request sent · waiting for Meera');
    });

    it('never shows an enrollment number or email on a match card', async () => {
      renderApp({ path: '/explore/sports' });
      const list = await screen.findByRole('list', { name: 'Games' });
      expect(list.textContent).not.toMatch(/E\d{2}[A-Z]{4}\d{4}/);
      expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
    });
  });

  describe('Lost & Found', () => {
    it('shows LOST/FOUND, the author, and opens the post', async () => {
      const { user, router } = renderApp({ path: '/explore/lost' });
      const list = await screen.findByRole('list', { name: 'Lost and found items' });
      const earbuds = within(list).getByRole('button', { name: /Black earbuds case/ });
      expect(earbuds).toHaveTextContent('FOUND');
      expect(earbuds).toHaveTextContent('Anonymous');
      const id = within(list).getByRole('button', { name: /Student ID/ });
      expect(within(id).getByText('Meera · BBA · 2nd year')).toBeInTheDocument();
      expect(id.textContent).not.toMatch(/E21ECEU0213/);
      await user.click(earbuds);
      expect(router.state.location.pathname).toBe('/lost/l1');
      expect(await screen.findByRole('heading', { name: 'Black earbuds case' })).toBeInTheDocument();
    });
  });
});
