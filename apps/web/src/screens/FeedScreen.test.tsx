import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { renderApp } from '../test/render';

const posts = () => within(screen.getByRole('list', { name: 'Posts' })).getAllByRole('article');

describe('Feed', () => {
  it('renders posts with flair, author and counts', async () => {
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Campus' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Everything/ })).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Posts' });
    expect(posts()).toHaveLength(5);

    const named = screen.getByRole('article', { name: /Made a one-page summary/ });
    expect(within(named).getByText('E22CSEU0451')).toBeInTheDocument();
    expect(within(named).getByRole('img', { name: 'Verified student' })).toBeInTheDocument();
    expect(within(named).getByRole('link', { name: /Made a one-page summary/ })).toHaveAttribute('href', '/post/p2');

    const anon = screen.getByRole('article', { name: /geyser in B-block/ });
    expect(within(anon).getByText('Anonymous')).toBeInTheDocument();
    expect(within(anon).queryByText(/E\d{2}[A-Z]+\d{4}/)).not.toBeInTheDocument();
    expect(within(anon).queryByRole('img', { name: 'Verified student' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Photo: Earbuds case, library stairs' })).toBeInTheDocument();
  });

  it('opens on Hot; New sorts newest first and goes in the URL', async () => {
    const { user, router } = renderApp();
    await screen.findByRole('list', { name: 'Posts' });
    expect(screen.getByRole('radio', { name: 'Hot' })).toHaveAttribute('aria-checked', 'true');
    expect(posts()[0]).toHaveTextContent('Made a one-page summary');

    await user.click(screen.getByRole('radio', { name: 'New' }));
    expect(router.state.location.search).toBe('?sort=new');
    await waitFor(() => expect(posts()[0]).toHaveTextContent('Best late-night food'));
  });

  it('shows 20 posts, then loads the next 20', async () => {
    const api = createMockApi({ signedIn: true });
    for (let i = 0; i < 25; i++) await api.feed.create({ flair: 'meme', text: `Filler post ${i}`, anonymous: true });
    const { user } = renderApp({ api });
    await screen.findByRole('list', { name: 'Posts' });
    expect(posts()).toHaveLength(20);

    await user.click(screen.getByRole('button', { name: 'Load more posts' }));
    await waitFor(() => expect(posts()).toHaveLength(30));
    expect(screen.queryByRole('button', { name: 'Load more posts' })).not.toBeInTheDocument();
  });

  it('filters by flair from the flair sheet', async () => {
    const { user, router } = renderApp();
    await screen.findByRole('list', { name: 'Posts' });
    await user.click(screen.getByRole('button', { name: /Everything/ }));
    const sheet = screen.getByRole('dialog', { name: 'Flairs' });
    await user.click(within(sheet).getByRole('button', { name: 'Food' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Food' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?flair=food');
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toHaveTextContent('Best late-night food');
  });

  it('searches with the q param and shows the empty state', async () => {
    const { user, router } = renderApp();
    await screen.findByRole('list', { name: 'Posts' });
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search posts' }), 'zzzz');
    expect(await screen.findByText('Quiet here. Nothing matches yet.')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=zzzz');
  });

  it('voting on a poll reveals the results', async () => {
    const { user } = renderApp();
    const poll = await screen.findByRole('article', { name: /Best late-night food/ });
    expect(within(poll).getByText(/312 votes · .* · Results after you vote/)).toBeInTheDocument();
    expect(within(poll).queryByText(/%$/)).not.toBeInTheDocument();

    await user.click(within(poll).getByRole('button', { name: 'Kathi' }));

    expect(await within(poll).findByText('46%')).toBeInTheDocument();
    expect(within(poll).getByText(/313 votes · .* · Your vote is private/)).toBeInTheDocument();
    expect(within(poll).queryByRole('button', { name: 'Kathi' })).not.toBeInTheDocument();
    expect(within(poll).getByText('(your vote)')).toBeInTheDocument();
  });

  it('••• → Report hides the post and confirms with a toast', async () => {
    const { user } = renderApp();
    const card = await screen.findByRole('article', { name: /geyser in B-block/ });
    await user.click(within(card).getByRole('button', { name: 'Post options' }));
    const menu = screen.getByRole('dialog', { name: 'Post options' });
    expect(within(menu).getByRole('button', { name: /Block author/ })).toBeInTheDocument();
    await user.click(within(menu).getByRole('button', { name: 'Report' }));

    expect(await screen.findByText("Reported. Moderators won't see who posted it.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('article', { name: /geyser in B-block/ })).not.toBeInTheDocument());
    expect(posts()).toHaveLength(4);
  });

  it('Save keeps the post and says Saved', async () => {
    const { user } = renderApp();
    const card = await screen.findByRole('article', { name: /Shaded benches/ });
    await user.click(within(card).getByRole('button', { name: 'Post options' }));
    await user.click(screen.getByRole('button', { name: 'Save for later' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Shaded benches/ })).toBeInTheDocument();
  });

  it('upvotes a post', async () => {
    const { user } = renderApp();
    const card = await screen.findByRole('article', { name: /Shaded benches/ });
    await user.click(within(card).getByRole('button', { name: 'Upvote, 212' }));
    expect(await within(card).findByRole('button', { name: 'Upvote, 213' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('the bell opens notifications that link into the app', async () => {
    const { user, router } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Notifications, 3 new' }));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    await user.click(within(panel).getByRole('link', { name: /4 replies on your post/ }));
    expect(router.state.location.pathname).toBe('/post/p3');
  });
});
