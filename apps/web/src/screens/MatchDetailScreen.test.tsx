import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import type { MatchRow } from '../api/mock/seed';
import { renderApp } from '../test/render';

const ENROLLMENT = /E\d{2}[A-Z]{4}\d{4}/;
const withMatch = (matchId: string, patch: Partial<MatchRow>) => (rows: MatchRow[]) =>
  rows.map((m) => (m.id === matchId ? { ...m, ...patch } : m));
const playing = () => within(screen.getByRole('region', { name: 'Playing' }));
const names = () => playing().getAllByRole('listitem').map((li) => li.textContent);

/** I'm in Meera's Football (accepted), with our DM. */
const inFootball = (matches?: (rows: MatchRow[]) => MatchRow[]) => createMockApi({
  signedIn: true,
  ...(matches ? { matches } : {}),
  joinRequests: (rows) => [...rows, { id: 'jr_me', matchId: 'm2', playerId: 'a_me', status: 'accepted', decidedAt: new Date().toISOString() }],
  conversations: (rows) => [...rows, { id: 'dm_fb', subject: { kind: 'match', matchId: 'm2' }, starterId: 'a_me', ownerId: 'a_213', createdAt: new Date().toISOString(), readCount: {} }],
});

describe('Game page', () => {
  it('shows the sport, venue, level, players and who is in, by first name only', async () => {
    renderApp({ path: '/games/m1' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Badminton' })).toBeInTheDocument();
    expect(screen.getByText('Organized by Aarav')).toBeInTheDocument();
    expect(screen.getByText('Indoor court 2')).toBeInTheDocument();
    expect(screen.getByText('Intermediate')).toBeInTheDocument();
    expect(screen.getByText('3 of 4 · Need 1')).toBeInTheDocument();
    expect(names()).toEqual(['AAaravOrganizer', '+2+2 friendsComing with Aarav']);
    expect(document.body.textContent).not.toMatch(ENROLLMENT);
    expect(document.body.textContent).not.toMatch(/@bennett\.edu\.in/);
  });

  it("I'm in opens a private DM with the organizer, then shows Requested", async () => {
    const { user, router } = renderApp({ path: '/games/m1' });
    expect(await screen.findByText('Opens a private chat with Aarav')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "I'm in" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
    expect(await screen.findByRole('region', { name: 'Join request' })).toHaveTextContent('Request sent · waiting for Aarav');
    await act(() => router.navigate('/games/m1'));
    expect(await screen.findByText('Requested · waiting for Aarav')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "I'm in" })).not.toBeInTheDocument();
  });

  it('Message organizer opens the DM without asking to join', async () => {
    const { user, router, api } = renderApp({ path: '/games/m1' });
    await user.click(await screen.findByRole('button', { name: 'Message Aarav' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
    expect((await api.sports.get('m1')).myRequest).toBe('none');
  });

  it('a full game offers Message, not I am in', async () => {
    renderApp({ path: '/games/m4' });
    expect(await screen.findByRole('button', { name: 'Message Ishaan' })).toBeInTheDocument();
    expect(screen.getByText('This game is full')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "I'm in" })).not.toBeInTheDocument();
  });

  it('says when a game is gone, and goes back to Sports when opened directly', async () => {
    const { user, router } = renderApp({ path: '/games/nope' });
    expect(await screen.findByText('This game is gone.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(router.state.location.pathname).toBe('/explore/sports');
  });

  it('a Sports card opens the game page', async () => {
    const { user, router } = renderApp({ path: '/explore/sports' });
    const list = await screen.findByRole('list', { name: 'Matches' });
    await user.click(within(list).getByRole('link', { name: 'Football' }));
    expect(router.state.location.pathname).toBe('/games/m2');
    expect(await screen.findByRole('heading', { level: 1, name: 'Football' })).toBeInTheDocument();
  });
});

describe('Game page: a player', () => {
  it('opens the group chat, messages the organizer, and leaves after confirming', async () => {
    const { user, router } = renderApp({ path: '/games/m2', api: inFootball() });
    expect(await screen.findByText("You're in")).toBeInTheDocument();
    expect(screen.getByText('8 of 10 · Need 2')).toBeInTheDocument();
    expect(names()).toEqual(['MMeeraOrganizer', 'KKabirYou', '+6+6 friendsComing with Meera']);
    expect(playing().queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Leave game' }));
    const sheet = screen.getByRole('dialog', { name: 'Leave this game?' });
    expect(sheet).toHaveTextContent("Your spot goes back to Meera. You can ask again later if there's still room.");
    await user.click(within(sheet).getByRole('button', { name: 'Leave game' }));

    expect(await screen.findByText('You left the game')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: "I'm in" })).toBeInTheDocument();
    expect(screen.getByText('7 of 10 · Need 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open group chat' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Message Meera' }));
    expect(router.state.location.pathname).toBe('/messages/dm_fb');
  });

  it('Open group chat goes to the game chat', async () => {
    const { user, router } = renderApp({ path: '/games/m2', api: inFootball() });
    await user.click(await screen.findByRole('button', { name: 'Open group chat' }));
    expect(router.state.location.pathname).toBe('/games/m2/chat');
  });

  it('offers no Leave game once the game has started', async () => {
    renderApp({ path: '/games/m2', api: inFootball(withMatch('m2', { startsAt: new Date(Date.now() - 60_000).toISOString() })) });
    expect(await screen.findByText("You're in")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave game' })).not.toBeInTheDocument();
  });

  it('a removed player sees why, and cannot ask again', async () => {
    const api = createMockApi({ signedIn: true, joinRequests: (rows) => [...rows, { id: 'jr_me', matchId: 'm2', playerId: 'a_me', status: 'removed' }] });
    renderApp({ path: '/games/m2', api });
    expect(await screen.findByText('The organizer removed you from this game')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Removed from this game' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: "I'm in" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open group chat' })).not.toBeInTheDocument();
  });

  it('a cancelled game says so', async () => {
    renderApp({ path: '/games/m2', api: createMockApi({ signedIn: true, matches: withMatch('m2', { status: 'cancelled' }) }) });
    expect(await screen.findByText('This game was cancelled.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Game cancelled' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: "I'm in" })).not.toBeInTheDocument();
  });
});

describe('Game page: the organizer', () => {
  it('sees the group chat, my requests, and Remove next to each player', async () => {
    const { user, router } = renderApp({ path: '/games/m3' });
    expect(await screen.findByRole('button', { name: 'Open group chat' })).toBeInTheDocument();
    expect(names()).toEqual(['KKabirOrganizer · You', 'DDevRemove', '+3+3 friendsComing with you']);
    expect(playing().queryByRole('button', { name: 'Remove Kabir' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join requests' }));
    expect(router.state.location.pathname).toBe('/plans');
    expect(router.state.location.search).toBe('?tab=messages');
  });

  it('Remove asks first, then frees the spot', async () => {
    const { user } = renderApp({ path: '/games/m3' });
    expect(await screen.findByText('5 of 8 · Need 3')).toBeInTheDocument();
    await user.click(playing().getByRole('button', { name: 'Remove Dev' }));
    const sheet = screen.getByRole('dialog', { name: 'Remove Dev?' });
    expect(sheet).toHaveTextContent("Their spot opens up again. Dev leaves the group chat and can't ask to join this game again.");
    await user.click(within(sheet).getByRole('button', { name: 'Remove Dev' }));
    expect(await screen.findByText('Dev was removed')).toBeInTheDocument();
    await waitFor(() => expect(playing().queryByText('Dev')).not.toBeInTheDocument());
    expect(screen.getByText('4 of 8 · Need 4')).toBeInTheDocument();
  });

  it('Keep closes the confirm without removing anyone', async () => {
    const { user, api } = renderApp({ path: '/games/m3' });
    await user.click(await screen.findByRole('button', { name: 'Remove Dev' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove Dev?' })).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Remove Dev?' })).not.toBeInTheDocument());
    expect((await api.sports.get('m3')).members).toHaveLength(2);
  });

  it('leaving says who becomes the organizer, then hands the game over', async () => {
    const { user } = renderApp({ path: '/games/m3' });
    await user.click(await screen.findByRole('button', { name: 'Leave game' }));
    const sheet = screen.getByRole('dialog', { name: 'Leave this game?' });
    expect(sheet).toHaveTextContent('Dev becomes the organizer. Anyone still waiting to join is declined, and you leave the group chat.');
    await user.click(within(sheet).getByRole('button', { name: 'Leave game' }));

    expect(await screen.findByText('You left the game. Dev is the organizer now.')).toBeInTheDocument();
    await waitFor(() => expect(names()).toEqual(['DDevOrganizer', '+3+3 friendsComing with Dev']));
    expect(await screen.findByRole('button', { name: "I'm in" })).toBeInTheDocument();
    expect(screen.getByText('4 of 8 · Need 4')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open group chat' })).not.toBeInTheDocument();
  });

  it('with nobody else in it, says the game will be cancelled', async () => {
    const api = createMockApi({ signedIn: true, joinRequests: (rows) => rows.filter((r) => r.id !== 'jr2') });
    const { user } = renderApp({ path: '/games/m3', api });
    await user.click(await screen.findByRole('button', { name: 'Leave game' }));
    const sheet = screen.getByRole('dialog', { name: 'Leave this game?' });
    expect(sheet).toHaveTextContent('Nobody else is in this game, so it will be cancelled.');
    await user.click(within(sheet).getByRole('button', { name: 'Leave and cancel game' }));
    expect(await within(screen.getByRole('status')).findByText('Game cancelled')).toBeInTheDocument();
    expect(await screen.findByText('This game was cancelled.')).toBeInTheDocument();
  });

  it('offers no Remove or Leave once the game has started', async () => {
    renderApp({ path: '/games/m3', api: createMockApi({ signedIn: true, matches: withMatch('m3', { startsAt: new Date(Date.now() - 60_000).toISOString() }) }) });
    expect(await screen.findByRole('button', { name: 'Open group chat' })).toBeInTheDocument();
    expect(playing().queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave game' })).not.toBeInTheDocument();
  });
});
