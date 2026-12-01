import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { renderApp } from '../test/render';

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;

describe('Sports DM: organizer', () => {
  it("shows Riya's request on my Cricket with Accept / Decline; Accept fills a spot", async () => {
    const { user } = renderApp({ path: '/messages/dm2' });
    expect(await screen.findByRole('heading', { name: 'Riya' })).toBeInTheDocument();
    const strip = screen.getByRole('region', { name: 'Match' });
    expect(strip).toHaveTextContent('Cricket');
    expect(strip).toHaveTextContent('Need 3');
    expect(strip).toHaveTextContent('Organizing');
    const log = screen.getByRole('log', { name: 'Messages' });
    expect(await within(log).findByText('Can I join? I bowl medium pace.')).toBeInTheDocument();

    const banner = screen.getByRole('region', { name: 'Join request' });
    expect(banner).toHaveTextContent('Riya asked to join');
    expect(within(banner).getByRole('button', { name: 'Decline' })).toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Accept' }));

    await waitFor(() => expect(screen.getByRole('region', { name: 'Join request' })).toHaveTextContent('You accepted Riya'));
    expect(within(screen.getByRole('region', { name: 'Join request' })).queryByRole('button')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('region', { name: 'Match' })).toHaveTextContent('Need 2'));
  });

  it('Decline answers the request without filling a spot', async () => {
    const { user } = renderApp({ path: '/messages/dm2' });
    const banner = await screen.findByRole('region', { name: 'Join request' });
    await user.click(within(banner).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Join request' })).toHaveTextContent('You declined Riya'));
    expect(screen.getByRole('region', { name: 'Match' })).toHaveTextContent('Need 3');
  });

  it('shows the display name only: no enrollment number, no verified check, no email', async () => {
    renderApp({ path: '/messages/dm2' });
    await within(await screen.findByRole('log', { name: 'Messages' })).findByText('Can I join? I bowl medium pace.');
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
    expect(screen.queryByRole('img', { name: 'Verified student' })).not.toBeInTheDocument();
    // The Buy & Sell payment note doesn't belong in a match DM.
    expect(screen.queryByText(/Circle never handles payments/)).not.toBeInTheDocument();
  });
});

describe('Sports DM: player', () => {
  it('shows the pending request, says hi, and withdraws', async () => {
    const api = createMockApi({ signedIn: true });
    const { conversationId } = await api.sports.requestToJoin('m1');
    const { user } = renderApp({ path: `/messages/${conversationId}`, api });

    expect(await screen.findByRole('heading', { name: 'Aarav' })).toBeInTheDocument();
    const strip = screen.getByRole('region', { name: 'Match' });
    expect(strip).toHaveTextContent('Badminton');
    expect(strip).toHaveTextContent('Need 1');
    expect(strip).toHaveTextContent('Playing');
    expect(await screen.findByText(/^Say hi to Aarav about Badminton on /)).toBeInTheDocument();

    const banner = screen.getByRole('region', { name: 'Join request' });
    expect(banner).toHaveTextContent('Request sent · waiting for Aarav');
    await user.click(within(banner).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Join request' })).toHaveTextContent('You withdrew your request'));

    await user.click(within(screen.getByRole('region', { name: 'Join request' })).getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Join request' })).toHaveTextContent('Request sent · waiting for Aarav'));
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
  });

  it("sees You're in once accepted, and couldn't-take-you once declined", async () => {
    const accepted = createMockApi({
      signedIn: true,
      joinRequests: (rows) => [...rows, { id: 'jr_a', matchId: 'm2', playerId: 'a_me', status: 'accepted' }],
    });
    const a = await accepted.sports.messageOrganizer('m2');
    const first = renderApp({ path: `/messages/${a.conversationId}`, api: accepted });
    expect(await screen.findByRole('region', { name: 'Join request' })).toHaveTextContent("You're in");
    first.unmount();

    const declined = createMockApi({
      signedIn: true,
      joinRequests: (rows) => [...rows, { id: 'jr_d', matchId: 'm2', playerId: 'a_me', status: 'declined' }],
    });
    const d = await declined.sports.messageOrganizer('m2');
    renderApp({ path: `/messages/${d.conversationId}`, api: declined });
    const banner = await screen.findByRole('region', { name: 'Join request' });
    expect(banner).toHaveTextContent("Meera couldn't take you this time");
    expect(within(banner).getByRole('button', { name: 'Ask again' })).toBeInTheDocument();
  });
});

describe('Messages list with both kinds of DM', () => {
  it('shows the match DM with the name only, next to the listing DM with name + enrollment ✓', async () => {
    renderApp({ path: '/plans?tab=messages' });
    const list = await screen.findByRole('list', { name: 'Conversations' });

    const lamp = within(list).getByRole('link', { name: /Study lamp/ });
    expect(lamp).toHaveTextContent('Riya');
    expect(lamp).toHaveTextContent('E24BBAU0332');
    expect(within(lamp).getByRole('img', { name: 'Verified student' })).toBeInTheDocument();

    const cricket = within(list).getByRole('link', { name: /Cricket/ });
    expect(cricket).toHaveTextContent('Riya');
    expect(cricket).toHaveTextContent('Need 3');
    expect(cricket).toHaveTextContent('Can I join? I bowl medium pace.');
    expect(cricket).toHaveAttribute('href', '/messages/dm2');
    expect(cricket.textContent).not.toMatch(ENROLLMENT);
    expect(within(cricket).queryByRole('img', { name: 'Verified student' })).not.toBeInTheDocument();
    expect(within(cricket).getByLabelText('1 unread')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
  });
});
