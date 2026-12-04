import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NEW_POSTS_POLL_MS } from '@circle/shared';
import { ApiError } from '../api';
import { createMockApi } from '../api/mock';
import { fillerPosts } from '../test/fixtures';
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
    expect(within(named).getByText('Aarav')).toBeInTheDocument();
    expect(within(named).getByText('CSE · 3rd year')).toBeInTheDocument();
    expect(named.textContent).not.toMatch(/E22CSEU0451/);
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
    const { user } = renderApp({ api: createMockApi({ signedIn: true, posts: fillerPosts(25) }) });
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

  it("shows a closed poll's results to everyone, with my pick if I voted", async () => {
    const closed = (votedIn: boolean) => createMockApi({
      signedIn: true,
      posts: (seeded) => seeded.map((p) => (p.id === 'p1' && p.poll
        ? { ...p, poll: { ...p.poll, endsAt: new Date(Date.now() - 60_000).toISOString(), ...(votedIn ? { myVote: 'o2' } : {}) } }
        : p)),
    });
    const { unmount } = renderApp({ api: closed(false) });
    let poll = await screen.findByRole('article', { name: /Best late-night food/ });
    expect(within(poll).getByText('312 votes · Ended · Poll closed')).toBeInTheDocument();
    expect(within(poll).getByText('46%')).toBeInTheDocument();
    expect(within(poll).queryByRole('button', { name: 'Kathi' })).not.toBeInTheDocument();
    expect(within(poll).queryByText('(your vote)')).not.toBeInTheDocument();
    unmount();

    renderApp({ api: closed(true) });
    poll = await screen.findByRole('article', { name: /Best late-night food/ });
    expect(within(poll).getByText('Night canteen').closest('div')).toHaveTextContent('Night canteen (your vote)');
  });

  const openMenu = async (user: ReturnType<typeof renderApp>['user'], name: RegExp) => {
    const card = await screen.findByRole('article', { name });
    await user.click(within(card).getByRole('button', { name: 'Post options' }));
    return screen.getByRole('dialog', { name: 'Post options' });
  };

  it('the bookmark saves a post, and tapping it again removes it from saved', async () => {
    const { user, api } = renderApp();
    const card = await screen.findByRole('article', { name: /Shaded benches/ });
    const save = within(card).getByRole('button', { name: 'Save post' });
    expect(save).toHaveAttribute('aria-pressed', 'false');
    await user.click(save);
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Save post' })).toHaveAttribute('aria-pressed', 'true'));
    expect((await api.feed.saved()).map((p) => p.id)).toEqual(['p5']);

    await user.click(within(card).getByRole('button', { name: 'Save post' }));
    expect(await screen.findByText('Removed from saved')).toBeInTheDocument();
    expect(await api.feed.saved()).toEqual([]);
  });

  it('deletes my own post after a confirm step', async () => {
    const { user } = renderApp();
    await user.click(within(await openMenu(user, /geyser in B-block/)).getByRole('button', { name: 'Delete post' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete this post?' });
    expect(within(confirm).getByText("It's gone for everyone. Replies stay.")).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Post deleted')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Delete this post?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /geyser in B-block/ })).not.toBeInTheDocument();
    expect(posts()).toHaveLength(4);
  });

  it('Cancel keeps the post', async () => {
    const { user } = renderApp();
    await user.click(within(await openMenu(user, /geyser in B-block/)).getByRole('button', { name: 'Delete post' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Delete this post?' })).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Delete this post?' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: /geyser in B-block/ })).toBeInTheDocument();
  });

  it("others' posts have only the bookmark: no ••• menu, so no Delete, Report, Block or Show less", async () => {
    renderApp();
    const card = await screen.findByRole('article', { name: /Shaded benches/ });
    expect(within(card).getByRole('button', { name: 'Save post' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Post options' })).not.toBeInTheDocument();
  });

  it('the ••• menu on my own post holds only Delete post', async () => {
    const { user } = renderApp();
    const menu = await openMenu(user, /geyser in B-block/);
    expect(within(menu).getAllByRole('button').map((b) => b.textContent)).toEqual(['Delete post']);
  });

  it('upvotes a post', async () => {
    const { user } = renderApp();
    const card = await screen.findByRole('article', { name: /Shaded benches/ });
    await user.click(within(card).getByRole('button', { name: 'Upvote, 212' }));
    expect(await within(card).findByRole('button', { name: 'Upvote, 213' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the rate-limit message when upvoting too fast', async () => {
    const api = createMockApi({ signedIn: true });
    api.feed.setUpvote = async () => {
      throw new ApiError('rate_limited', 'Slow down a bit, try again in 7 minutes.');
    };
    const { user } = renderApp({ api });
    const card = await screen.findByRole('article', { name: /Shaded benches/ });
    await user.click(within(card).getByRole('button', { name: 'Upvote, 212' }));
    expect(await screen.findByText('Slow down a bit, try again in 7 minutes.')).toBeInTheDocument();
  });

  it('the bell opens notifications that link into the app', async () => {
    const { user, router } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Notifications, 5 new' }));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    await user.click(within(panel).getByRole('link', { name: /New reply to your reply/ }));
    expect(router.state.location.pathname).toBe('/post/p3');
  });

  it('shows how long ago each notification came, and marks them read on close', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Notifications, 5 new' }));
    const links = within(screen.getByRole('dialog', { name: 'Notifications' })).getAllByRole('link');
    expect(links.slice(0, 3).map((l) => l.querySelector('time')?.textContent)).toEqual(['15m', '25m', '30m']);
    expect(links[2]).toHaveTextContent(/New reply to your reply \(new\)Is anyone else's geyser/);

    await user.click(screen.getByRole('button', { name: 'Notifications, 5 new' }));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('"New posts ↑" appears when posts arrive, and only a tap loads them', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    try {
      const { user, api } = renderApp({ path: '/?sort=new' });
      await screen.findByRole('list', { name: 'Posts' });
      await api.feed.create({ flair: 'meme', text: 'Fresh off the press', anonymous: true });
      await vi.advanceTimersByTimeAsync(NEW_POSTS_POLL_MS - 1000);
      expect(screen.queryByRole('button', { name: /new post/ })).not.toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(1000);
      const pill = await screen.findByRole('button', { name: '1 new post' });
      expect(screen.getAllByRole('status').some((el) => el.textContent === '1 new post at the top')).toBe(true);
      expect(posts()[0]).toHaveTextContent('Best late-night food'); // the feed never jumps by itself

      await user.click(pill);
      await waitFor(() => expect(posts()[0]).toHaveTextContent('Fresh off the press'));
      expect(posts()).toHaveLength(6);
      expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
      expect(screen.queryByRole('button', { name: /new post/ })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
      scrollTo.mockRestore();
    }
  });
});
