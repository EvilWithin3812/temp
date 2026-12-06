import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FLAIRS, type AdminOverview, type AdminSystem } from '@circle/shared';
import type { CircleApi } from '../api';
import { createMockApi } from '../api/mock';
import { renderApp } from '../test/render';

const overviewFixture: AdminOverview = {
  range: '7d',
  accounts: { value: 412, previous: 400 }, // ▲ 3%
  newAccounts: { value: 12, previous: 0 }, // —
  activeUsers: { value: 80, previous: 100 }, // ▼ 20%
  posts: { value: 1234, previous: null }, // nothing to compare
  errors24h: null,
  databaseBytes: 38 * 1024 * 1024,
  databaseLimitBytes: 500 * 1024 * 1024,
  mediaBytes: null,
  costUsd: null,
  costForecastUsd: null,
  series: [
    { at: '2026-11-30T18:30:00.000Z', signups: 3, active: 40 },
    { at: '2026-12-01T18:30:00.000Z', signups: 5, active: 52 },
  ],
};

function apiWith(admin: Partial<CircleApi['admin']>): CircleApi {
  const api = createMockApi({ signedIn: true });
  return { ...api, admin: { ...api.admin, ...admin } };
}

/** No export of any kind, on any tab. */
function expectNoExport() {
  expect(screen.queryByRole('button', { name: /export|download|csv/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /export|download|csv/i })).not.toBeInTheDocument();
  expect(screen.queryByText(/export/i)).not.toBeInTheDocument();
}

describe('Admin · Overview', () => {
  it('shows the headline numbers with ▲/▼ against the previous period and — for what AWS could not read', async () => {
    renderApp({ path: '/admin', api: apiWith({ overview: async () => overviewFixture }) });
    const accounts = await screen.findByRole('region', { name: 'Accounts' });
    expect(within(accounts).getByText('412')).toBeInTheDocument();
    expect(within(accounts).getByText('▲ 3%')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'New' })).getByText('—')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Active' })).getByText('▼ 20%')).toBeInTheDocument();
    const posts = screen.getByRole('region', { name: 'Posts' });
    expect(within(posts).getByText('1,234')).toBeInTheDocument();
    expect(within(posts).queryByText(/[▲▼]/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Errors 24 h' })).getByText('—')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Database' })).getByText('38 MB')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Database' })).getByText('8% of 500 MB')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'AWS this month' })).getByText('—')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Sign-ups and active users, 1 Dec to 2 Dec: 8 sign-ups/ })).toBeInTheDocument();
    expectNoExport();
  });

  it('says all good with no errors, and shows the AWS bill in dollars and rupees', async () => {
    renderApp({ path: '/admin' });
    expect(await screen.findByText('all good')).toBeInTheDocument();
    const aws = screen.getByRole('region', { name: 'AWS this month' });
    expect(within(aws).getByText('$1.84')).toBeInTheDocument();
    expect(within(aws).getByText('≈ ₹156')).toBeInTheDocument();
  });

  it('range pills change the URL and the query', async () => {
    const api = createMockApi({ signedIn: true });
    const spy = vi.spyOn(api.admin, 'overview');
    const { user, router } = renderApp({ path: '/admin', api });
    await screen.findByRole('region', { name: 'Accounts' });
    await user.click(screen.getByRole('radio', { name: '30d' }));
    expect(router.state.location.search).toBe('?range=30d');
    await waitFor(() => expect(spy).toHaveBeenCalledWith('30d'));
    await user.click(screen.getByRole('radio', { name: 'Activity' }));
    expect(router.state.location.pathname).toBe('/admin/activity');
    expect(router.state.location.search).toBe('?range=30d');
  });

  it('a failed load shows a calm message with a retry', async () => {
    let calls = 0;
    const api = apiWith({
      overview: async (range) => {
        if (range === '30d' && ++calls <= 2) throw new Error('boom'); // the first try and its one retry
        return { ...overviewFixture, range };
      },
    });
    const { user } = renderApp({ path: '/admin?range=30d', api });
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent("Couldn't load these numbers.");
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('region', { name: 'Accounts' })).toBeInTheDocument();
  });
});

describe('Admin · People', () => {
  it('lists accounts with dates only (never a time), 50 at a time', async () => {
    const { user } = renderApp({ path: '/admin/people' });
    const list = await screen.findByRole('region', { name: 'Accounts' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(50);
    expect(screen.getByText('Showing 50 of 120')).toBeInTheDocument();
    expect(list.textContent).toMatch(/Joined \d{1,2} [A-Z][a-z]{2}/);
    expect(list.textContent).toMatch(/Seen (today|yesterday|\d{1,2} [A-Z][a-z]{2})/);
    expect(list.textContent).toMatch(/Staff & faculty/);
    expect(list.textContent).toMatch(/E2\d[A-Z]{4}\d{4} · [^·]+ · \d(st|nd|rd|th) yr/);
    expect(list.textContent).not.toMatch(/\d{1,2}:\d{2}/);
    expect(screen.getByRole('region', { name: 'Returning users' })).toHaveTextContent("64% of last week's sign-ups came back");

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Showing 100 of 120')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Showing 120 of 120')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Accounts' }).textContent).not.toMatch(/\d{1,2}:\d{2}/);
    expectNoExport();
  });

  it('kind chips (with counts), course and batch pickers go into the URL and the request', async () => {
    const api = createMockApi({ signedIn: true });
    const spy = vi.spyOn(api.admin, 'people');
    const { user, router } = renderApp({ path: '/admin/people', api });
    await screen.findByRole('region', { name: 'Accounts' });
    expect(screen.getByRole('radio', { name: 'All 120' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Students 108' }));
    expect(router.state.location.search).toBe('?kind=student');
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ kind: 'student', cursor: undefined }));
    await screen.findByText('Showing 50 of 108');

    await user.click(screen.getByRole('button', { name: /Course/ }));
    const sheet = screen.getByRole('dialog', { name: 'Course' });
    await user.click(within(sheet).getByRole('button', { name: /^CSE/ }));
    expect(router.state.location.search).toBe('?kind=student&course=CSE');

    await user.click(screen.getByRole('button', { name: /Batch/ }));
    await user.click(within(screen.getByRole('dialog', { name: 'Batch' })).getByRole('button', { name: /^2023/ }));
    expect(router.state.location.search).toBe('?kind=student&course=CSE&batch=2023');
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ kind: 'student', course: 'CSE', batch: 2023, cursor: undefined }));
    const rows = within(await screen.findByRole('region', { name: 'Accounts' })).getAllByRole('listitem');
    for (const row of rows) expect(row.textContent).toMatch(/E23[A-Z]{4}\d{4} · CSE/);
  });

  it('search (name or enrollment) settles into the URL', async () => {
    const api = createMockApi({ signedIn: true });
    const spy = vi.spyOn(api.admin, 'people');
    const { user, router } = renderApp({ path: '/admin/people', api });
    await screen.findByRole('region', { name: 'Accounts' });
    await user.type(screen.getByRole('searchbox', { name: 'Search people' }), 'Diya');
    await waitFor(() => expect(router.state.location.search).toBe('?q=Diya'));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ q: 'Diya', cursor: undefined }));
    await waitFor(() => {
      const rows = within(screen.getByRole('region', { name: 'Accounts' })).getAllByRole('listitem');
      expect(rows.every((r) => r.textContent?.includes('Diya'))).toBe(true);
    });
  });
});

describe('Admin · Activity', () => {
  it('totals by section with ▲/▼, a sparkline on tap, flairs, a 7×24 heat map and most used', async () => {
    const { user, container } = renderApp({ path: '/admin/activity' });
    const totals = await screen.findByRole('region', { name: 'Totals' });
    for (const group of ['People', 'Feed', 'Explore', 'DMs']) expect(within(totals).getByRole('heading', { name: group })).toBeInTheDocument();
    expect(within(totals).queryByRole('heading', { name: 'Usage' })).not.toBeInTheDocument();
    expect(totals.textContent).toMatch(/[▲▼—]|0%/);

    const posts = within(totals).getByRole('button', { name: /^Posts/ });
    expect(posts).toHaveAttribute('aria-expanded', 'false');
    await user.click(posts);
    expect(posts).toHaveAttribute('aria-expanded', 'true');
    expect(within(totals).getByRole('img', { name: /Posts over the range: low \d+, high \d+/ })).toBeInTheDocument();

    expect(within(screen.getByRole('region', { name: 'Top flairs' })).getAllByRole('listitem')).toHaveLength(FLAIRS.length);
    expect(container.querySelectorAll('[data-heat-cell]')).toHaveLength(168);
    expect(screen.getByRole('img', { name: /Busiest: (Mon|Tue|Wed|Thu|Fri|Sat|Sun) around/ })).toBeInTheDocument();
    const mostUsed = within(screen.getByRole('region', { name: 'Most used' })).getAllByRole('listitem');
    expect(mostUsed).toHaveLength(6);
    const ns = mostUsed.map((li) => Number(li.textContent!.replace(/\D/g, '')));
    expect([...ns].sort((a, b) => b - a)).toEqual(ns);
    expectNoExport();
  });

  it('range "All" has nothing to compare with: no arrows', async () => {
    renderApp({ path: '/admin/activity?range=all' });
    const totals = await screen.findByRole('region', { name: 'Totals' });
    expect(totals.textContent).not.toMatch(/[▲▼]/);
  });
});

describe('Admin · System', () => {
  it('shows status, speed, traffic, storage, cost, alerts and admin visits', async () => {
    renderApp({ path: '/admin/system' });
    expect(await screen.findByRole('region', { name: 'Status' })).toHaveTextContent('All systems normal');
    expect(screen.getByText('updated 3 min ago')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Speed' })).getByText('84 ms')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Traffic 24 h' })).getByText('91.4%')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Database used' })).toHaveAttribute('aria-valuenow', '8');
    expect(screen.getByRole('meter', { name: 'Budget used this month' })).toHaveAttribute('aria-valuenow', '31');
    const visits = screen.getByRole('region', { name: 'Admin visits' });
    expect(visits.textContent).toMatch(/Kabir.*today, \d{1,2}:\d{2} [ap]m/);
    expectNoExport();
  });

  it('amber with errors, red when the site is down, — for numbers AWS could not read', async () => {
    const base = await createMockApi({ signedIn: true }).admin.system();
    const withErrors: AdminSystem = { ...base, health: { ...base.health, status: 'errors', errors24h: 3, medianMs: null } };
    const { unmount } = renderApp({ path: '/admin/system', api: apiWith({ system: async () => withErrors }) });
    expect(await screen.findByRole('region', { name: 'Status' })).toHaveTextContent('Some errors in the last 24 h');
    expect(within(screen.getByRole('region', { name: 'Speed' })).getByText('—')).toBeInTheDocument();
    unmount();

    renderApp({ path: '/admin/system', api: apiWith({ system: async () => ({ ...base, health: { ...base.health, status: 'down' } }) }) });
    expect(await screen.findByRole('region', { name: 'Status' })).toHaveTextContent('Site down');
  });
});
