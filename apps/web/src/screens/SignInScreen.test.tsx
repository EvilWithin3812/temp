import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/render';

describe('Sign in', () => {
  it('signs in with a university Microsoft account and lands on the feed', async () => {
    const { user, router, api } = renderApp({ path: '/sign-in', signedIn: false });
    expect(await screen.findByRole('heading', { name: /Where campus\s*actually talks\./ })).toBeInTheDocument();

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

    const showAs = screen.getByRole('radiogroup', { name: 'What should plan members call you?' });
    await user.click(within(showAs).getByRole('radio', { name: 'Kabir M.' }));
    await user.click(screen.getByRole('button', { name: 'Enter Circle' }));

    await screen.findByRole('heading', { name: 'Campus' });
    expect(router.state.location.pathname).toBe('/');
    expect((await api.auth.getMe())?.rideNameStyle).toBe('first_initial');
  });

  it('rejects a personal Microsoft account', async () => {
    const { user } = renderApp({ path: '/sign-in', signedIn: false });
    await user.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    await user.click(screen.getByRole('button', { name: /kabir\.m@outlook\.com/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That's a personal account. Use your @bennett.edu.in account to join.");
    expect(screen.getByRole('dialog', { name: 'Pick an account' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Check your details/ })).not.toBeInTheDocument();
  });

  it('signs in with an email code, typing the name', async () => {
    const { user, router, api } = renderApp({ path: '/sign-in', signedIn: false });
    await user.click(await screen.findByRole('button', { name: 'Email me a code instead' }));
    expect(screen.getByText("Your email only proves you're a student. It's never shown to anyone.")).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the part before @bennett.edu.in');

    await user.type(screen.getByLabelText('University email'), 'e23bbau0107');
    await user.click(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByRole('heading', { name: 'Enter the code' })).toBeInTheDocument();
    expect(screen.getByText(/Sent to e23•••07@bennett\.edu\.in/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend in 0:\d\d/ })).toBeDisabled();
    const verify = screen.getByRole('button', { name: 'Verify' });
    expect(verify).toBeDisabled();

    await user.type(screen.getByLabelText('Verification code'), '12a3456');
    expect(screen.getByLabelText('Verification code')).toHaveValue('123456');
    await user.click(verify);

    expect(await screen.findByRole('heading', { name: /Check your details\./ })).toBeInTheDocument();
    expect(screen.getByText('Email code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Type your name' })).toBeDisabled();
    await user.type(screen.getByLabelText('Your full name'), 'Kabir Malhotra');
    expect(screen.getByRole('radio', { name: 'Kabir' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('button', { name: 'Enter Circle' }));

    await screen.findByRole('heading', { name: 'Campus' });
    expect(router.state.location.pathname).toBe('/');
    expect((await api.auth.getMe())?.fullName).toBe('Kabir Malhotra');
  });
});
