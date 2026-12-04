import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

describe('Lost & Found post', () => {
  it('"This is mine" asks the check question, then opens a private chat where the poster stays anonymous', async () => {
    const { user, router } = renderApp({ path: '/lost/l1' });
    expect(await screen.findByRole('heading', { name: 'Black earbuds case' })).toBeInTheDocument();
    expect(screen.getByText('Library stairs')).toBeInTheDocument();
    expect(screen.getByText('Anonymous')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Photo of black earbuds case' }).tagName).toBe('IMG');

    await user.click(screen.getByRole('button', { name: 'This is mine' }));
    const sheet = screen.getByRole('dialog', { name: 'This is mine' });
    expect(within(sheet).getByRole('button', { name: 'Send answer' })).toBeDisabled();
    await user.type(within(sheet).getByRole('textbox', { name: 'What sticker is on the back?' }), 'A blue whale');
    await user.click(within(sheet).getByRole('button', { name: 'Send answer' }));

    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
    expect(await screen.findByText('Check answer: A blue whale')).toBeInTheDocument();
    const strip = screen.getByRole('region', { name: 'Lost and found post' });
    expect(strip).toHaveTextContent('Black earbuds case');
    expect(strip).toHaveTextContent('Replying');
    expect(strip.querySelector('img')?.getAttribute('src')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Anonymous' })).toBeInTheDocument();
    // Ishaan posted it anonymously: nothing about him reaches the screen.
    expect(document.body).not.toHaveTextContent(/Ishaan|E25CSEU0907/);
  });

  it('a lost item without a check question opens the chat straight away; going back offers "Open chat"', async () => {
    const { user, router } = renderApp({ path: '/lost/l2' });
    await user.click(await screen.findByRole('button', { name: 'I found it' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/messages\/dm_/));
    expect(await screen.findByText('Tell the poster where you found the blue steel bottle.')).toBeInTheDocument();

    await router.navigate('/lost/l2');
    expect(await screen.findByRole('button', { name: 'Open chat' })).toBeInTheDocument();
  });

  it('shows the enrollment number of a named poster', async () => {
    renderApp({ path: '/lost/l3' });
    expect(await screen.findByRole('heading', { name: 'Student ID, CSE 2026' })).toBeInTheDocument();
    expect(screen.getByText('Meera · BBA · 2nd year')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/E21ECEU0213/);
    // No photo: no photo block on the post.
    expect(screen.queryByRole('img', { name: /Photo of|No photo/ })).not.toBeInTheDocument();
  });

  it('the poster marks a lost item as got back: it shows as closed and takes no new replies', async () => {
    const api = createMockApi({ signedIn: true });
    const mine = await api.lostFound.create({ kind: 'lost', what: 'Red umbrella', where: 'Block A lobby', when: new Date().toISOString(), anonymous: true });
    const { user } = renderApp({ path: `/lost/${mine.id}`, api });
    await user.click(await screen.findByRole('button', { name: 'Got it back' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Got it back?' })).getByRole('button', { name: 'Got it back' }));
    expect(await screen.findByText('GOT IT BACK')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Closed' })).toBeDisabled();
    await expect(api.lostFound.resolve(mine.id)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('staff post anonymously without a switch', async () => {
    const { user } = renderApp({ path: '/explore/lost', api: mockApiWithAuth({ getMe: async () => staffMe }) });
    await user.click(await screen.findByRole('button', { name: 'Post item' }));
    const sheet = await screen.findByRole('dialog', { name: 'Lost or found' });
    expect(within(sheet).queryByRole('switch', { name: /Post anonymously/ })).not.toBeInTheDocument();
    expect(within(sheet).getByText(/always anonymous/)).toBeInTheDocument();
  });
});
