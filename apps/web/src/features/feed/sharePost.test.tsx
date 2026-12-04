import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/render';
import { sharePostUrl } from './sharePost';

const LINE = 'On Cirxle: "Shaded benches between the sports complex and the academic blocks, please."';

/** Gives jsdom a share sheet (it has none). */
function stubShare(impl: (data: ShareData) => Promise<void>) {
  const share = vi.fn(impl);
  Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true });
  return share;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
  // user-event keeps one clipboard stub across tests: drop the spies on it.
  vi.restoreAllMocks();
});

const firstShareButton = async () => {
  const article = (await screen.findAllByRole('article'))[0]!;
  return within(article).getByRole('button', { name: 'Share post' });
};

describe('Share a post', () => {
  it('builds the /p/<id> link on this origin', () => {
    expect(sharePostUrl('p5', 'https://circle.example')).toBe('https://circle.example/p/p5');
    expect(sharePostUrl('p5')).toBe(`${window.location.origin}/p/p5`);
  });

  it('opens the share sheet with a short line and the link (never the author), and says nothing after', async () => {
    const share = stubShare(async () => {});
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('heading', { level: 1, name: /Shaded benches/ });
    await user.click(screen.getByRole('button', { name: 'Share post' }));
    expect(share).toHaveBeenCalledWith({ text: LINE, url: `${window.location.origin}/p/p5` });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shares from the feed card too', async () => {
    const share = stubShare(async () => {});
    const { user } = renderApp();
    await user.click(await firstShareButton());
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0]![0].url).toMatch(new RegExp(`^${window.location.origin}/p/p\\d+$`));
  });

  it('shows nothing when the person cancels the share sheet', async () => {
    const share = stubShare(async () => {
      throw new DOMException('Share canceled', 'AbortError');
    });
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('heading', { level: 1, name: /Shaded benches/ });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(screen.getByRole('button', { name: 'Share post' }));
    expect(share).toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('without a share sheet, copies the line and the link and says so', async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('heading', { level: 1, name: /Shaded benches/ });
    // user-event installs its own clipboard on setup; spy on that one.
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(screen.getByRole('button', { name: 'Share post' }));
    expect(writeText).toHaveBeenCalledWith(`${LINE}\n${window.location.origin}/p/p5`);
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
  });

  it("says so when the link can't be copied", async () => {
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('heading', { level: 1, name: /Shaded benches/ });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Share post' }));
    expect(await screen.findByText("Couldn't copy the link")).toBeInTheDocument();
  });

  it('falls back to copying if the share sheet refuses for another reason', async () => {
    stubShare(async () => {
      throw new DOMException('No user activation', 'NotAllowedError');
    });
    const { user } = renderApp({ path: '/post/p5' });
    await screen.findByRole('heading', { level: 1, name: /Shaded benches/ });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(screen.getByRole('button', { name: 'Share post' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${LINE}\n${window.location.origin}/p/p5`));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
  });
});

describe('/p/:postId', () => {
  it('replaces the shared link with the post', async () => {
    const { router } = renderApp({ path: '/p/p5' });
    expect(await screen.findByRole('heading', { level: 1, name: /Shaded benches/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/post/p5');
    expect(router.state.historyAction).toBe('REPLACE');
  });
});
