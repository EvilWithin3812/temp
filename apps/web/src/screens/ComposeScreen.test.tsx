import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

describe('Compose', () => {
  it('names what is missing on the Post button until the post is valid', async () => {
    const { user } = renderApp({ path: '/compose' });
    expect(await screen.findByRole('button', { name: 'Write something' })).toBeDisabled();

    await user.type(screen.getByLabelText('Post text'), 'Which mess has the best paneer?');
    expect(screen.getByRole('button', { name: 'Pick a flair' })).toBeDisabled();
    expect(screen.getByText('469')).toBeInTheDocument();

    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Food' }));
    await user.click(screen.getByRole('button', { name: 'Create a poll' }));
    expect(screen.getByRole('button', { name: 'Add 2 more options' })).toBeDisabled();
    expect(screen.getByText('Ends in 1 day · votes are private')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Option 1' }), 'North mess');
    await user.click(screen.getByRole('button', { name: 'Add option' }));
    await user.click(screen.getByRole('button', { name: 'Add option' }));
    expect(screen.getByRole('button', { name: 'Add option' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Remove option 4' }));
    expect(screen.queryByRole('textbox', { name: 'Option 4' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 1 more option' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Option 3' }), 'South mess');
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled();
    // Types ~70 characters one by one; under a full parallel run that can exceed the 5 s default.
  }, 20_000);

  it('posts a poll that stays open for the chosen length', async () => {
    const api = createMockApi({ signedIn: true });
    const { user } = renderApp({ path: '/compose', api });
    await user.type(await screen.findByLabelText('Post text'), 'Mess or Kathi?');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Food' }));
    await user.click(screen.getByRole('button', { name: 'Create a poll' }));
    const length = screen.getByRole('radiogroup', { name: 'Poll length' });
    expect(within(length).getByRole('radio', { name: '1 day' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(length).getByRole('radio', { name: '7 days' }));
    expect(screen.getByText('Ends in 7 days · votes are private')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Option 1' }), 'Mess');
    await user.type(screen.getByRole('textbox', { name: 'Option 2' }), 'Kathi');
    await user.click(screen.getByRole('button', { name: 'Post' }));

    expect(await screen.findByText('Posted')).toBeInTheDocument();
    const [mine] = await api.feed.mine();
    const days = (new Date(mine!.poll!.endsAt).getTime() - new Date(mine!.createdAt).getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
  }, 20_000);

  it('lets staff post only anonymously', async () => {
    const { user } = renderApp({ path: '/compose', api: mockApiWithAuth({ getMe: async () => staffMe }) });
    await user.click(await screen.findByRole('button', { name: 'Posting as Anonymous' }));
    const sheet = screen.getByRole('dialog', { name: 'Post as' });
    expect(within(sheet).getByText('Readers see “Anonymous”. Nothing else.')).toBeInTheDocument();
    expect(within(sheet).queryByRole('radiogroup', { name: 'Post as' })).not.toBeInTheDocument();
  });

  it('shows the enrollment number only as the named option', async () => {
    const { user } = renderApp({ path: '/compose' });
    // Anonymous by default, shown on the small chip beside the text.
    await user.click(await screen.findByRole('button', { name: 'Posting as Anonymous' }));
    const sheet = screen.getByRole('dialog', { name: 'Post as' });
    const postAs = within(sheet).getByRole('radiogroup', { name: 'Post as' });
    expect(within(postAs).getByRole('radio', { name: 'Anonymous' })).toHaveAttribute('aria-checked', 'true');
    expect(await within(postAs).findByRole('radio', { name: 'E23BBAU0107' })).toBeInTheDocument();
    expect(within(sheet).getByText('Readers see “Anonymous”. Nothing else.')).toBeInTheDocument();
    expect(within(sheet).getByText('Your sign-in email is never shown, to anyone')).toBeInTheDocument();
    await user.click(within(postAs).getByRole('radio', { name: 'E23BBAU0107' }));
    expect(within(sheet).getByText('Readers see your enrollment number with a check.')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Posting as E23BBAU0107' })).toBeInTheDocument();
  });

  it('creates a post with a photo and returns to the feed', async () => {
    const { user, router } = renderApp({ path: '/compose' });
    await user.type(await screen.findByLabelText('Post text'), 'Found a blue umbrella outside the library.');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Help' }));
    await user.click(screen.getByRole('button', { name: 'Add photo' }));
    expect(screen.getByRole('button', { name: 'Add photo' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('group', { name: 'Attached photo' })).toHaveTextContent('Photo attached');

    await user.click(screen.getByRole('button', { name: 'Post' }));

    expect(await screen.findByText('Posted')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    const card = await screen.findByRole('article', { name: /blue umbrella/ });
    expect(within(card).getByText('Anonymous')).toBeInTheDocument();
    expect(within(card).getByRole('img', { name: 'Photo: Photo attached' })).toBeInTheDocument();
    expect(within(card).queryByText('E23BBAU0107')).not.toBeInTheDocument();
  });

  it('stays on Compose and shows the limit message after 5 posts in an hour', async () => {
    const api = createMockApi({ signedIn: true });
    for (let i = 0; i < 5; i++) await api.feed.create({ flair: 'meme', text: `post ${i}`, anonymous: true });
    const { user, router } = renderApp({ path: '/compose', api });
    await user.type(await screen.findByLabelText('Post text'), 'One more');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Rant' }));
    await user.click(screen.getByRole('button', { name: 'Post' }));

    expect(await screen.findByText('Slow down a bit, try again in 60 minutes.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/compose');
  });

  it('Cancel leaves without posting', async () => {
    const { user, router } = renderApp({ path: '/compose' });
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(router.state.location.pathname).toBe('/');
  });
});
