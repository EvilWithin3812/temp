import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

/** The <li> of the reply with this text. */
const replyItem = (text: string) => screen.getByText(text).closest('li')!;
const topLevel = () => within(screen.getByRole('list', { name: 'Replies' })).getAllByRole('listitem').filter((li) => li.parentElement === screen.getByRole('list', { name: 'Replies' }));

describe('Thread', () => {
  it('lets staff reply only anonymously', async () => {
    renderApp({ path: '/post/p5', api: mockApiWithAuth({ getMe: async () => staffMe }) });
    expect(await screen.findByRole('textbox', { name: 'Write a reply' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Anonymous/ })).not.toBeInTheDocument();
  });

  it('shows the post, OP / Anonymous / enrollment authors and nested replies', async () => {
    renderApp({ path: '/post/p5' });
    expect(await screen.findByRole('heading', { level: 1, name: /Shaded benches/ })).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Replies' });

    // Top sort: r1 (54) first; its children, oldest first, sit flat under it and say who they answer.
    const first = topLevel()[0]!;
    expect(within(first).getAllByText('Anonymous')[0]).toBeInTheDocument();
    const kids = within(first).getAllByRole('listitem');
    expect(kids).toHaveLength(2);
    expect(within(kids[0]!).getByText('OP')).toBeInTheDocument();
    expect(kids[0]).toHaveTextContent('Putting this in the student council form');
    expect(within(kids[0]!).getByText('replying to Anonymous')).toBeInTheDocument();
    expect(within(kids[1]!).getByText('replying to OP')).toBeInTheDocument();
    expect(within(replyItem('The library one works, at least.')).getByText('replying to Anonymous')).toBeInTheDocument();

    expect(screen.getByText('E21ECEU0213')).toBeInTheDocument();
    expect(topLevel().map((li) => li.querySelector('p')?.textContent)).toEqual([
      'Yes please. Even a few trees would help, the walk back from labs is the worst.',
      "There's a campus feedback form on the portal. If enough of us submit it, it comes up in the monthly meeting.",
      'Add water coolers to that list.',
      'Benches, shade and charging points. Dream setup.',
    ]);
  });

  it('shows every anonymous replier as just Anonymous: no per-thread labels anywhere', async () => {
    renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    // Seeded p5 has four different anonymous non-OP repliers; none can be told apart.
    const names = within(screen.getByRole('list', { name: 'Replies' })).getAllByText(/^(Anonymous|OP|E\d{2}[A-Z]+\d{4})$/);
    expect(names.map((n) => n.textContent).filter((t) => t === 'Anonymous').length).toBeGreaterThanOrEqual(4);
    expect(document.body.textContent).not.toMatch(/Anon \d/);
    expect(screen.queryByText(/label/i)).not.toBeInTheDocument();
  });

  it('sorts by Newest', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(screen.getByRole('radio', { name: 'Newest' }));
    await waitFor(() => expect(topLevel()[0]).toHaveTextContent('Dream setup'));
  });

  it('posts an anonymous reply, shown as just Anonymous', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    const anon = screen.getByRole('switch', { name: /Anonymous/ });
    expect(anon).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText("Your name isn't shown")).toBeInTheDocument();

    await user.type(screen.getByLabelText('Write a reply'), 'Count me in for the petition.');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));

    expect(await screen.findByText("Replied as Anonymous. Only you know it's you.")).toBeInTheDocument();
    await waitFor(() => expect(topLevel()[0]).toHaveTextContent('Count me in for the petition.'));
    expect(within(topLevel()[0]!).getByText('Anonymous')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Anon \d/);
    expect(screen.getByRole('radio', { name: 'Newest' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Write a reply')).toHaveValue('');
  });

  it('replies to a reply with the enrollment number after a warning', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(within(replyItem('Add water coolers to that list.')).getAllByRole('button', { name: 'Reply to Anonymous' })[0]!);
    expect(screen.getByText('Anonymous', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByLabelText('Write a reply')).toHaveAttribute('placeholder', 'Reply to Anonymous…');

    await user.click(screen.getByRole('switch', { name: /Anonymous/ }));
    expect(screen.getByText('Your enrollment number E23BBAU0107 will show on this reply.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Write a reply'), 'And shade at the bus stop.');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Replied as E23BBAU0107.')).toBeInTheDocument();

    const parent = topLevel().find((li) => li.textContent?.includes('Add water coolers'))!;
    await waitFor(() => expect(within(parent).getByText('And shade at the bus stop.')).toBeInTheDocument());
    expect(within(replyItem('And shade at the bus stop.')).getByText('replying to Anonymous')).toBeInTheDocument();
    expect(screen.queryByText('Replying to')).not.toBeInTheDocument();
  });

  it('cancels a reply target', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(screen.getByRole('button', { name: 'Reply to E21ECEU0213' }));
    await user.click(screen.getByRole('button', { name: 'Cancel replying to E21ECEU0213' }));
    expect(screen.getByLabelText('Write a reply')).toHaveAttribute('placeholder', 'Add a reply…');
  });

  it('replies to a child reply: it stays under the first-level reply and says who it answers', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(screen.getByRole('button', { name: 'Reply to OP' }));
    expect(screen.getByLabelText('Write a reply')).toHaveAttribute('placeholder', 'Reply to OP…');
    await user.type(screen.getByLabelText('Write a reply'), 'Sending it now.');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));

    await waitFor(() => expect(within(topLevel()[0]!).getByText('Sending it now.')).toBeInTheDocument());
    expect(within(replyItem('Sending it now.')).getByText('replying to OP')).toBeInTheDocument();
  });

  it("has no menu on other people's replies, and no Report", async () => {
    renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    expect(screen.queryByRole('button', { name: 'Reply options' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Report/)).not.toBeInTheDocument();
  });

  it('deletes my reply after a confirm; it shows deleted and the reply under it stays', async () => {
    const api = createMockApi({ signedIn: true });
    const mine = await api.feed.reply('p5', { replyToId: null, text: 'Wrong thread, sorry.', anonymous: true });
    await api.feed.reply('p5', { replyToId: mine.id, text: 'No worries.', anonymous: true });
    const { user } = renderApp({ path: '/post/p5', api });
    await screen.findByRole('list', { name: 'Replies' });

    const item = replyItem('Wrong thread, sorry.');
    await user.click(within(item).getAllByRole('button', { name: 'Reply options' })[0]!);
    await user.click(screen.getByRole('button', { name: 'Delete reply' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete this reply?' });
    expect(confirm).toHaveTextContent('It shows as deleted. Replies under it stay.');
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Reply deleted')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Wrong thread, sorry.')).not.toBeInTheDocument());
    const deleted = screen.getByText('deleted').closest('li')!;
    expect(within(deleted).getByText('No worries.')).toBeInTheDocument();
    expect(within(deleted).getAllByRole('button', { name: /Upvote reply/ })).toHaveLength(1); // only the child's
  });

  it('deleting my post goes back to the feed, where it is gone', async () => {
    const { user, router } = renderApp({ path: '/post/p3' });
    await user.click(await screen.findByRole('button', { name: 'Post options' }));
    await user.click(screen.getByRole('button', { name: 'Delete post' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Delete this post?' })).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Post deleted')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await screen.findByRole('list', { name: 'Posts' });
    expect(screen.queryByRole('article', { name: /geyser in B-block/ })).not.toBeInTheDocument();
  });
});
