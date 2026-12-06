import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../test/render';

/** Delete a chat for me (decision 44), in Plans → Messages. */
const chats = () => screen.getByRole('list', { name: 'Conversations' });
const lampRow = () => within(chats()).queryByRole('link', { name: /Study lamp/ });

describe('Delete a chat', () => {
  it('asks first, removes it for me, and Undo brings it back', async () => {
    const { user } = renderApp({ path: '/plans?tab=messages' });
    await screen.findByRole('list', { name: 'Conversations' });
    expect(lampRow()).toBeInTheDocument();

    await user.click(within(chats()).getAllByRole('button', { name: /^Delete chat with/ })[0]!);
    const sheet = await screen.findByRole('dialog', { name: 'Delete this chat?' });
    expect(sheet).toHaveTextContent("It's removed for you only.");
    await user.click(within(sheet).getByRole('button', { name: 'Keep' }));
    expect(lampRow()).toBeInTheDocument();

    const row = lampRow()!.closest('li')!;
    await user.click(within(row).getByRole('button', { name: /^Delete chat with/ }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Delete this chat?' })).getByRole('button', { name: 'Delete chat' }));
    await waitFor(() => expect(lampRow()).not.toBeInTheDocument());
    expect(await screen.findByText('Chat deleted')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(lampRow()).toBeInTheDocument());
  });

  it('a request waiting for my answer has no Delete', async () => {
    renderApp({ path: '/plans?tab=messages' });
    const requests = await screen.findByRole('list', { name: 'Requests' });
    expect(within(requests).queryByRole('button', { name: /^Delete chat/ })).not.toBeInTheDocument();
  });
});
