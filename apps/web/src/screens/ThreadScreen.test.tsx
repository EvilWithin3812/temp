import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

const topLevel = () => within(screen.getByRole('list', { name: 'Replies' })).getAllByRole('listitem').filter((li) => li.parentElement === screen.getByRole('list', { name: 'Replies' }));

describe('Thread', () => {
  it('lets staff reply only anonymously', async () => {
    renderApp({ path: '/post/p5', api: mockApiWithAuth({ getMe: async () => staffMe }) });
    expect(await screen.findByRole('textbox', { name: 'Write a reply' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Anonymous/ })).not.toBeInTheDocument();
  });

  it('shows the post, OP / Anon / enrollment labels and nested replies', async () => {
    renderApp({ path: '/post/p5' });
    expect(await screen.findByRole('heading', { level: 1, name: /Shaded benches/ })).toBeInTheDocument();
    expect(screen.getByText('Anonymous people get a label that stays the same in this thread only.')).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Replies' });

    // Top sort: r1 (54) first, its child r1a by the OP is nested under it.
    const first = topLevel()[0]!;
    expect(first).toHaveTextContent('Anon 1');
    const kids = within(first).getAllByRole('listitem');
    expect(kids).toHaveLength(1);
    expect(within(kids[0]!).getByText('OP')).toBeInTheDocument();
    expect(kids[0]).toHaveTextContent('Putting this in the student council form');

    expect(screen.getByText('E21ECEU0213')).toBeInTheDocument();
    expect(screen.getAllByText('Anon 2').length).toBeGreaterThan(0);
    expect(topLevel().map((li) => li.querySelector('p')?.textContent)).toEqual([
      'Yes please. Even a few trees would help, the walk back from labs is the worst.',
      "There's a campus feedback form on the portal. If enough of us submit it, it comes up in the monthly meeting.",
      'Add water coolers to that list.',
      'Benches, shade and charging points. Dream setup.',
    ]);
  });

  it('sorts by Newest', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(screen.getByRole('radio', { name: 'Newest' }));
    await waitFor(() => expect(topLevel()[0]).toHaveTextContent('Dream setup'));
  });

  it('posts an anonymous reply and gets a thread label', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    const anon = screen.getByRole('switch', { name: /Anonymous/ });
    expect(anon).toHaveAttribute('aria-checked', 'true');

    await user.type(screen.getByLabelText('Write a reply'), 'Count me in for the petition.');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));

    expect(await screen.findByText("Replied as Anon 4. Only you know it's you.")).toBeInTheDocument();
    await waitFor(() => expect(topLevel()[0]).toHaveTextContent('Count me in for the petition.'));
    expect(topLevel()[0]).toHaveTextContent('Anon 4');
    expect(screen.getByRole('radio', { name: 'Newest' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Write a reply')).toHaveValue('');
  });

  it('replies to a reply with the enrollment number after a warning', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(screen.getByRole('button', { name: 'Reply to Anon 2' }));
    expect(screen.getByText('Anon 2', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByLabelText('Write a reply')).toHaveAttribute('placeholder', 'Reply to Anon 2…');

    await user.click(screen.getByRole('switch', { name: /Anonymous/ }));
    expect(screen.getByText('Your enrollment number E23BBAU0107 will show on this reply.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Write a reply'), 'And shade at the bus stop.');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Replied as E23BBAU0107.')).toBeInTheDocument();

    const parent = topLevel().find((li) => li.textContent?.includes('Add water coolers'))!;
    await waitFor(() => expect(within(parent).getByText('And shade at the bus stop.')).toBeInTheDocument());
    expect(screen.queryByText('Replying to')).not.toBeInTheDocument();
  });

  it('cancels a reply target', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(screen.getByRole('button', { name: 'Reply to E21ECEU0213' }));
    await user.click(screen.getByRole('button', { name: 'Cancel replying to E21ECEU0213' }));
    expect(screen.getByLabelText('Write a reply')).toHaveAttribute('placeholder', 'Add a reply…');
  });

  it('reports a reply', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('list', { name: 'Replies' });
    await user.click(screen.getAllByRole('button', { name: 'Reply options' })[0]!);
    await user.click(screen.getByRole('button', { name: 'Report reply' }));
    expect(await screen.findByText("Reported. Moderators won't see who wrote it.")).toBeInTheDocument();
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
