import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../api/mock';
import { renderApp } from '../test/render';
import { LIVE_POLL_MS } from './live';

afterEach(() => vi.useRealTimers());

describe('live lists', () => {
  it('the bell and the Plans badge re-check every 30 s without a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({ signedIn: true });
    const bell = vi.spyOn(api.notifications, 'list');
    const dms = vi.spyOn(api.messages, 'list');
    renderApp({ api });
    await screen.findByRole('navigation', { name: 'Main' });
    await waitFor(() => expect(bell).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dms).toHaveBeenCalledTimes(1));

    await act(() => vi.advanceTimersByTimeAsync(LIVE_POLL_MS));
    await waitFor(() => expect(bell).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(dms).toHaveBeenCalledTimes(2));
  });

  it('a new DM shows on the Plans badge on its own', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({ signedIn: true });
    const list = api.messages.list.bind(api.messages);
    let extra = 0;
    api.messages.list = async () => (await list()).map((c, i) => (i === 0 ? { ...c, unread: c.unread + extra } : c));
    renderApp({ api });
    expect(await screen.findByRole('link', { name: 'Plans, 4 unread' })).toBeInTheDocument();

    extra = 1;
    await act(() => vi.advanceTimersByTimeAsync(LIVE_POLL_MS));
    expect(await screen.findByRole('link', { name: 'Plans, 5 unread' })).toBeInTheDocument();
  });
});
