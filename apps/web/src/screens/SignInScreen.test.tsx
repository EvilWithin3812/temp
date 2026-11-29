import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PendingDetails } from '@circle/shared';
import { navigateAway } from '../lib/browser';
import { mockApiWithAuth, staffPending } from '../test/fixtures';
import { renderApp } from '../test/render';

vi.mock('../lib/browser', () => ({ navigateAway: vi.fn() }));

const START_URL = 'https://api.example.test/auth/microsoft/start';
/** Acts like the real API: Microsoft sign-in is a full-page redirect. */
const redirectApi = (pending: PendingDetails | null = null) =>
  mockApiWithAuth({ microsoft: { kind: 'redirect', url: START_URL }, getPendingDetails: async () => pending }, { signedIn: false });

describe('Sign in', () => {
  it('signs in with a university Microsoft account and lands on the feed', async () => {
    const { user, router, api } = renderApp({ path: '/sign-in', signedIn: false });
    expect(await screen.findByRole('heading', { name: /Where campus\s*actually talks\./ })).toBeInTheDocument();
    expect(screen.getByText('Prototype · sign-in simulated')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Continue with Microsoft' }));
    const picker = screen.getByRole('dialog', { name: 'Pick an account' });
    expect(within(picker).getByText('Microsoft sign-in · simulated')).toBeInTheDocument();
    await user.click(within(picker).getByRole('button', { name: /e23bbau0107@bennett\.edu\.in/ }));

    expect(await screen.findByRole('heading', { name: /Check your details\./ })).toBeInTheDocument();
    expect(screen.getByText('Kabir Malhotra')).toBeInTheDocument();
    expect(screen.getByText('Verified by your university account')).toBeInTheDocument();
    expect(screen.getByText('BBA (Hons)')).toBeInTheDocument();
    expect(screen.getByText('2023 · 4th year')).toBeInTheDocument();
    // The confirm step never shows the email.
    expect(screen.queryByText(/@bennett\.edu\.in/)).not.toBeInTheDocument();

    expect(screen.getByText('Your posts stay anonymous by default. Your email is never shown.')).toBeInTheDocument();
    expect(screen.queryByText(/Plan members will see you/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enter Circle' }));

    await screen.findByRole('heading', { name: 'Campus' });
    expect(router.state.location.pathname).toBe('/');
    expect((await api.auth.getMe())?.firstName).toBe('Kabir');
  });

  it('rejects a personal Microsoft account', async () => {
    const { user } = renderApp({ path: '/sign-in', signedIn: false });
    await user.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    await user.click(screen.getByRole('button', { name: /kabir\.m@outlook\.com/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That's a personal account. Use your @bennett.edu.in account to join.");
    expect(screen.getByRole('dialog', { name: 'Pick an account' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Check your details/ })).not.toBeInTheDocument();
  });

  it('shows why the last sign-in failed', async () => {
    renderApp({ path: '/sign-in?error=suspended', signedIn: false });
    expect(await screen.findByRole('alert')).toHaveTextContent('Your account is suspended.');
  });

  it('ignores unknown error codes', async () => {
    renderApp({ path: '/sign-in?error=whatever', signedIn: false });
    await screen.findByRole('button', { name: 'Continue with Microsoft' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('redirects to the API for Microsoft sign-in, without the prototype label', async () => {
    const { user } = renderApp({ path: '/sign-in', api: redirectApi() });
    await user.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    expect(navigateAway).toHaveBeenCalledWith(START_URL);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Prototype · sign-in simulated')).not.toBeInTheDocument();
  });

  it('goes straight to "Check your details." when the account is pending after the redirect back', async () => {
    const details: PendingDetails = { kind: 'student', fullName: 'Kabir Malhotra', enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4 };
    renderApp({ path: '/sign-in', api: redirectApi(details) });
    expect(await screen.findByRole('heading', { name: /Check your details\./ })).toBeInTheDocument();
    expect(screen.getByText('BBA (Hons)')).toBeInTheDocument();
    expect(screen.getByText('2023 · 4th year')).toBeInTheDocument();
  });

  it('shows staff no course or batch', async () => {
    renderApp({ path: '/sign-in', api: redirectApi(staffPending) });
    expect(await screen.findByRole('heading', { name: /Check your details\./ })).toBeInTheDocument();
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('Account')).toBeInTheDocument();
    expect(screen.queryByText('Course')).not.toBeInTheDocument();
    expect(screen.queryByText('Batch')).not.toBeInTheDocument();
  });

  it('offers no other way in than Microsoft', async () => {
    renderApp({ path: '/sign-in', signedIn: false });
    await screen.findByRole('button', { name: 'Continue with Microsoft' });
    expect(screen.queryByText(/code/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('Sign in · no dev picker', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('never shows the dev "Testing as" picker, even when the local API offers dev accounts', async () => {
    vi.stubEnv('VITE_API_URL', '/api');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(JSON.stringify([{ enrollment: 'E23BBAU0107', name: 'Kabir' }]), { status: 200 })));
    renderApp({ path: '/sign-in', api: redirectApi() });
    expect(await screen.findByRole('button', { name: 'Continue with Microsoft' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/dev only|seeded student|Testing as/i)).not.toBeInTheDocument();
  });
});
