import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import type { MatchChatRow, MatchRow } from '../api/mock/seed';
import { renderApp } from '../test/render';

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;
const withMatch = (matchId: string, patch: Partial<MatchRow>) => (rows: MatchRow[]) =>
  rows.map((m) => (m.id === matchId ? { ...m, ...patch } : m));
const line = (id: string, authorId: string, kind: MatchChatRow['kind'], text: string | null = null): MatchChatRow =>
  ({ id, matchId: 'm2', authorId, kind, text, sentAt: new Date(Date.now() - 60_000 + Number(id.slice(1))).toISOString() });

/** I'm in Meera's Football, with Riya too, and a chat history that has every kind of event. */
const inFootball = (matches?: (rows: MatchRow[]) => MatchRow[]) => createMockApi({
  signedIn: true,
  ...(matches ? { matches } : {}),
  joinRequests: (rows) => [
    ...rows,
    { id: 'jr_me', matchId: 'm2', playerId: 'a_me', status: 'accepted', decidedAt: new Date(Date.now() - 7_200_000).toISOString() },
    { id: 'jr_riya', matchId: 'm2', playerId: 'a_332', status: 'accepted', decidedAt: new Date(Date.now() - 3_600_000).toISOString() },
  ],
  matchChat: (rows) => [
    ...rows,
    line('x1', 'a_332', 'joined'),
    line('x2', 'a_118', 'left'),
    line('x3', 'a_907', 'removed'),
    line('x4', 'a_213', 'host'),
    line('x5', 'a_213', 'text', 'Kick-off at 6:30 sharp.'),
  ],
});

describe('Game group chat', () => {
  it('shows the game, its members, event lines and who said what, by first name only', async () => {
    renderApp({ path: '/games/m2/chat', api: inFootball() });
    expect(await screen.findByRole('heading', { level: 1, name: 'Football' })).toBeInTheDocument();
    expect(screen.getByText(/· Meera, Kabir, Riya$/)).toBeInTheDocument();
    const log = screen.getByRole('log', { name: 'Messages' });
    expect(await within(log).findByText('Riya joined')).toBeInTheDocument();
    expect(within(log).getByText('Dev left')).toBeInTheDocument();
    expect(within(log).getByText('Ishaan was removed')).toBeInTheDocument();
    expect(within(log).getByText('Meera is now the organizer')).toBeInTheDocument();
    expect(within(log).getByText('Kick-off at 6:30 sharp.').textContent).toBe('Meera: Kick-off at 6:30 sharp.');
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
  });

  it('sends a message to the game', async () => {
    const { user } = renderApp({ path: '/games/m3/chat' });
    await screen.findByText('Dev joined');
    await user.type(screen.getByLabelText('Message'), 'Nets at 4');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await within(screen.getByRole('log', { name: 'Messages' })).findByText('Nets at 4')).toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toHaveValue('');
  });

  it('as a player: the members sheet has no Remove, and links the game', async () => {
    const { user, router } = renderApp({ path: '/games/m2/chat', api: inFootball() });
    await screen.findByText('Riya joined');
    await user.click(screen.getByRole('button', { name: 'Members' }));
    const sheet = screen.getByRole('dialog', { name: 'In this game' });
    expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['MMeeraOrganizer', 'KKabirYou', 'RRiya']);
    expect(within(sheet).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Game details' }));
    expect(router.state.location.pathname).toBe('/games/m2');
  });

  it('is read-only once the game is over', async () => {
    renderApp({ path: '/games/m2/chat', api: inFootball(withMatch('m2', { startsAt: new Date(Date.now() - 3 * 3_600_000).toISOString() })) });
    expect(await screen.findByText('This game is over. The chat is read-only now.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
  });

  it('the organizer alone sees that nobody has joined yet', async () => {
    const api = createMockApi({ signedIn: true, joinRequests: (rows) => rows.filter((r) => r.id !== 'jr2'), matchChat: () => [] });
    renderApp({ path: '/games/m3/chat', api });
    expect(await screen.findByText('No one has joined yet. Players you accept join this chat.')).toBeInTheDocument();
  });

  it("isn't available to anyone outside the game", async () => {
    renderApp({ path: '/games/m1/chat' });
    expect(await screen.findByText(/This group chat isn't available/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Messages' })).toHaveAttribute('href', '/plans?tab=messages');
  });

  it('the organizer removes a player after confirming: an event line, and they leave the members', async () => {
    const { user, api } = renderApp({ path: '/games/m3/chat' });
    await screen.findByText('Dev joined');
    await user.click(screen.getByRole('button', { name: 'Members' }));
    const members = screen.getByRole('dialog', { name: 'In this game' });
    expect(within(members).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['KKabirOrganizer · You', 'DDevRemove']);
    await user.click(within(members).getByRole('button', { name: 'Remove Dev' }));
    const confirm = screen.getByRole('dialog', { name: 'Remove Dev?' });
    expect(confirm).toHaveTextContent('Their spot opens up again.');
    await user.click(within(confirm).getByRole('button', { name: 'Remove Dev' }));

    expect(await within(screen.getByRole('log', { name: 'Messages' })).findByText('Dev was removed')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/· Kabir$/)).toBeInTheDocument());
    expect((await api.sports.get('m3')).members.map((m) => m.name)).toEqual(['Kabir']);
  });

  it('back goes to Messages when opened directly', async () => {
    const { user, router } = renderApp({ path: '/games/m3/chat' });
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(router.state.location.pathname).toBe('/plans');
    expect(router.state.location.search).toBe('?tab=messages');
  });
});
