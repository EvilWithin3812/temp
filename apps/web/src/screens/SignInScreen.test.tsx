import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me, PendingDetails } from '@circle/shared';
import { getDevUser } from '../api';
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
    expect(screen.queryByText(/Prototype/)).not.toBeInTheDocument();
    expect(screen.getByText(/Currently for Bennett accounts only/)).toBeInTheDocument();
    const promises = screen.getByRole('list', { name: 'Your privacy' });
    expect(within(promises).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Anonymous by default', 'Not even we can see who posted', 'Every student is verified',
    ]);
    expect(within(promises).getAllByRole('listitem')[2]!.querySelector('svg')).toHaveAttribute('data-icon', 'shieldCheck');
    await user.click(screen.getByRole('button', { name: 'How anonymity works' }));
    const how = screen.getByRole('dialog', { name: 'How anonymity works' });
    expect(within(how).getByText(/not other students, not the university, not us/)).toBeInTheDocument();
    expect(within(how).getByText(/Photos and videos have their location removed/)).toBeInTheDocument();
    expect(how.textContent).not.toMatch(/staff|faculty/i);
    expect(within(how).getByText(/can still give you away/)).toBeInTheDocument();
    await user.click(within(how).getByRole('button', { name: 'Got it' }));

    await user.click(screen.getByRole('button', { name: 'Continue with Microsoft' }));
    const picker = await screen.findByRole('dialog', { name: 'Pick an account' });
    expect(within(picker).getByText('Microsoft sign-in · test accounts')).toBeInTheDocument();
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
    await user.click(screen.getByRole('button', { name: 'Enter Cirxle' }));

    await screen.findByRole('heading', { name: 'Campus' });
    expect(router.state.location.pathname).toBe('/');
    expect((await api.auth.getMe())?.firstName).toBe('Kabir');
  });

  it('rejects a personal Microsoft account', async () => {
    const { user } = renderApp({ path: '/sign-in', signedIn: false });
    await user.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    await user.click(screen.getByRole('button', { name: /kabir\.m@outlook\.com/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That's a personal account. Use your @bennett.edu.in account to join.");
    expect(await screen.findByRole('dialog', { name: 'Pick an account' })).toBeInTheDocument();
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

  it('redirects to the API for Microsoft sign-in', async () => {
    const { user } = renderApp({ path: '/sign-in', api: redirectApi() });
    await user.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    expect(navigateAway).toHaveBeenCalledWith(START_URL);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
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

describe('Sign in · dev "Testing as" (live API in AUTH_MODE=dev)', () => {
  const kabir: Me = {
    kind: 'student', firstName: 'Kabir', fullName: 'Kabir Malhotra', enrollment: 'E23BBAU0107', course: 'BBA (Hons)', year: 4,
    maskedEmail: 'e••••••@bennett.edu.in',
    visibility: { course: true, year: true, interests: false },
  };
  /** Like the dev API: no session, but X-Dev-User (the picked dev user) makes `/auth/session` active. */
  const devApi = () =>
    mockApiWithAuth({ microsoft: { kind: 'redirect', url: START_URL }, getMe: async () => (getDevUser() === kabir.enrollment ? kabir : null) }, { signedIn: false });
  const stubDevAccounts = (res: Response) => {
    const fetchMock = vi.fn<typeof fetch>(async () => res);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('shows the picker under Continue with Microsoft and signs straight in on a pick', async () => {
    vi.stubEnv('VITE_API_URL', '/api');
    const fetchMock = stubDevAccounts(new Response(JSON.stringify([{ enrollment: 'E23BBAU0107', name: 'Kabir' }]), { status: 200 }));
    const { user, router } = renderApp({ path: '/sign-in', api: devApi() });

    expect(await screen.findByRole('heading', { name: 'Dev only · test as a seeded student' })).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/dev/accounts');
    await user.click(screen.getByRole('button', { name: /Kabir/ }));

    await screen.findByRole('heading', { name: 'Campus' });
    expect(router.state.location.pathname).toBe('/');
    expect(getDevUser()).toBe('E23BBAU0107');
  });

  it('renders nothing extra when /dev/accounts 404s (real or off mode)', async () => {
    vi.stubEnv('VITE_API_URL', '/api');
    const fetchMock = stubDevAccounts(new Response(JSON.stringify({ error: { code: 'not_found', message: 'Not found' } }), { status: 404 }));
    renderApp({ path: '/sign-in', api: devApi() });

    expect(await screen.findByRole('button', { name: 'Continue with Microsoft' })).toBeInTheDocument();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/Dev only/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Loading dev accounts/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn't reach the local API/)).not.toBeInTheDocument();
  });

  it('is absent on the mock (no VITE_API_URL)', async () => {
    renderApp({ path: '/sign-in', signedIn: false });
    expect(await screen.findByRole('button', { name: 'Continue with Microsoft' })).toBeInTheDocument();
    expect(screen.queryByText(/Dev only/)).not.toBeInTheDocument();
  });
});
