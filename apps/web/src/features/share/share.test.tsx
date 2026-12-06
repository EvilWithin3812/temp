import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../api/mock';
import type { MatchRow, RideRow } from '../../api/mock/seed';
import { renderApp } from '../../test/render';

const ORIGIN = window.location.origin;

/** Gives jsdom a share sheet (it has none). */
function stubShare(impl: (data: ShareData) => Promise<void> = async () => {}) {
  const share = vi.fn(impl);
  Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true });
  return share;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
  // user-event keeps one clipboard stub across tests: drop the spies on it.
  vi.restoreAllMocks();
});

const withRide = (rideId: string, patch: Partial<RideRow>) => (rows: RideRow[]) => rows.map((r) => (r.id === rideId ? { ...r, ...patch } : r));
const withMatch = (matchId: string, patch: Partial<MatchRow>) => (rows: MatchRow[]) => rows.map((m) => (m.id === matchId ? { ...m, ...patch } : m));
const listing = async (title: string) => within(await screen.findByRole('list', { name: 'Listings' })).getByRole('listitem', { name: title });

describe('Share a ride, game, listing or Lost & Found item', () => {
  it('a ride page shares its /s/ride link and a line without names', async () => {
    const share = stubShare();
    const { user } = renderApp({ path: '/rides/ride1' });
    await user.click(await screen.findByRole('button', { name: 'Share ride' }));
    expect(share).toHaveBeenCalledWith({
      // The time is campus time (exact zone checks are in messages.test.ts); the mock dates rides on the machine's clock.
      text: expect.stringMatching(/^Cab to IGI Airport, T3 · \w{3} \d{1,2} \w{3} \d{1,2}:\d{2} [AP]M · 2 seats left on Cirxle$/),
      url: `${ORIGIN}/s/ride/ride1`,
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('a game page shares its /s/game link', async () => {
    const share = stubShare();
    const { user } = renderApp({ path: '/games/m1' });
    await user.click(await screen.findByRole('button', { name: 'Share game' }));
    expect(share).toHaveBeenCalledWith({
      text: expect.stringMatching(/^Badminton · \w{3} \d{1,2} \w{3} \d{1,2}:\d{2} [AP]M · need 1 player on Cirxle$/),
      url: `${ORIGIN}/s/game/m1`,
    });
  });

  it('a Lost & Found page shares its /s/lost link', async () => {
    const share = stubShare();
    const { user } = renderApp({ path: '/lost/l1' });
    await user.click(await screen.findByRole('button', { name: 'Share item' }));
    expect(share).toHaveBeenCalledWith({ text: 'Found: Black earbuds case · Library stairs on Cirxle', url: `${ORIGIN}/s/lost/l1` });
  });

  it('a Buy & Sell card shares its /s/sell link, never the seller', async () => {
    const share = stubShare();
    const { user } = renderApp({ path: '/explore/sell' });
    const card = await listing('Study lamp + extension board');
    await user.click(within(card).getByRole('button', { name: 'Share Study lamp + extension board' }));
    expect(share).toHaveBeenCalledWith({ text: 'Study lamp + extension board · ₹350 on Cirxle Buy & Sell', url: `${ORIGIN}/s/sell/s5` });
  });

  it('without a share sheet, copies the line and the link and says so', async () => {
    const { user } = renderApp({ path: '/lost/l2' });
    const button = await screen.findByRole('button', { name: 'Share item' });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(button);
    expect(writeText).toHaveBeenCalledWith(`Lost: Blue steel bottle · Block C on Cirxle\n${ORIGIN}/s/lost/l2`);
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
  });

  it('says nothing when the person cancels the share sheet', async () => {
    const share = stubShare(async () => {
      throw new DOMException('Share canceled', 'AbortError');
    });
    const { user } = renderApp({ path: '/games/m1' });
    const button = await screen.findByRole('button', { name: 'Share game' });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(button);
    expect(share).toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('No Share where it makes no sense', () => {
  it('not on a cancelled ride', async () => {
    renderApp({ path: '/rides/ride1', api: createMockApi({ signedIn: true, rides: withRide('ride1', { status: 'cancelled' }) }) });
    expect(await screen.findByRole('button', { name: 'Ride cancelled' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share ride' })).not.toBeInTheDocument();
  });

  it('not on a cancelled game', async () => {
    renderApp({ path: '/games/m1', api: createMockApi({ signedIn: true, matches: withMatch('m1', { status: 'cancelled' }) }) });
    expect(await screen.findByRole('heading', { level: 1, name: 'Badminton' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share game' })).not.toBeInTheDocument();
  });

  it('not on a sold listing', async () => {
    renderApp({ path: '/explore/sell' });
    const card = await listing('Mini fridge, 50 L');
    expect(within(card).getByText('SOLD')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^Share/ })).not.toBeInTheDocument();
  });

  it('not on a resolved Lost & Found item', async () => {
    const api = createMockApi({ signedIn: true });
    const mine = await api.lostFound.create({ kind: 'lost', what: 'Red umbrella', where: 'Block A lobby', when: new Date().toISOString(), anonymous: true });
    await api.lostFound.resolve(mine.id);
    renderApp({ path: `/lost/${mine.id}`, api });
    expect(await screen.findByText('GOT IT BACK')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share item' })).not.toBeInTheDocument();
  });
});

describe('/s/:kind/:id', () => {
  it.each([
    ['/s/ride/ride1', '/rides/ride1'],
    ['/s/game/m1', '/games/m1'],
    ['/s/sell/s5', '/explore/sell'],
    ['/s/lost/l1', '/lost/l1'],
    ['/s/nope/x', '/'],
  ])('%s replaces the shared link with %s', async (from, to) => {
    const { router } = renderApp({ path: from });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(to));
    expect(router.state.historyAction).toBe('REPLACE');
  });
});
