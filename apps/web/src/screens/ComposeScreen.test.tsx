import { act, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { createMockApi } from '../api/mock';
import { mockApiWithAuth, staffMe } from '../test/fixtures';
import { renderApp } from '../test/render';

import type * as Shrink from '../lib/shrinkPhoto';
import type * as Prepare from '../lib/prepareVideo';

// jsdom can't decode or draw images: shrinking hands the file back as a JPEG (lib/shrinkPhoto has its own tests).
vi.mock('../lib/shrinkPhoto', async (importOriginal) => ({
  ...(await importOriginal<typeof Shrink>()),
  shrinkPhoto: async (file: Blob) => new Blob([file], { type: 'image/jpeg' }),
}));

// jsdom has no WebCodecs or canvas: each test decides how preparing a video goes (lib/prepareVideo has its own tests).
const videoPrep = vi.hoisted(() => ({
  run: async (_file: Blob, _onProgress?: (p: number) => void): Promise<unknown> => undefined,
}));
vi.mock('../lib/prepareVideo', async (importOriginal) => ({
  ...(await importOriginal<typeof Prepare>()),
  prepareVideo: (file: Blob, onProgress?: (p: number) => void) => videoPrep.run(file, onProgress),
  videoCover: async () => new Blob(['cover'], { type: 'image/jpeg' }),
}));
const prepared = { blob: new Blob(['mp4'], { type: 'video/mp4' }), durationSec: 42, width: 1280, height: 720 };

const png = (name: string) => new File([name], `${name}.png`, { type: 'image/png' });
const mov = () => new File(['raw'], 'clip.mov', { type: 'video/quicktime' });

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

  it('shows my first name only as the named option', async () => {
    const { user } = renderApp({ path: '/compose' });
    // Anonymous by default, shown on the small chip beside the text.
    await user.click(await screen.findByRole('button', { name: 'Posting as Anonymous' }));
    const sheet = screen.getByRole('dialog', { name: 'Post as' });
    const postAs = within(sheet).getByRole('radiogroup', { name: 'Post as' });
    expect(within(postAs).getByRole('radio', { name: 'Anonymous' })).toHaveAttribute('aria-checked', 'true');
    expect(await within(postAs).findByRole('radio', { name: 'Kabir' })).toBeInTheDocument();
    expect(within(sheet).getByText('Readers see “Anonymous”. Nothing else.')).toBeInTheDocument();
    expect(within(sheet).getByText('Your sign-in email is never shown, to anyone')).toBeInTheDocument();
    await user.click(within(postAs).getByRole('radio', { name: 'Kabir' }));
    expect(within(sheet).getByText('Readers see your first name with a check (and your course and year, if you show them on You).')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Posting as Kabir' })).toBeInTheDocument();
  });

  it('uploads picked photos right away and posts them in order', async () => {
    const { user, router } = renderApp({ path: '/compose' });
    await user.type(await screen.findByLabelText('Post text'), 'Found a blue umbrella outside the library.');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Help' }));
    await user.upload(screen.getByTestId('photo-input'), [png('one'), png('two')]);

    expect(screen.getByRole('button', { name: 'Add photos' })).toHaveAttribute('aria-pressed', 'true');
    const strip = screen.getByRole('group', { name: 'Photos, 2 of 5' });
    expect(await within(strip).findByRole('group', { name: 'Photo 2, ready' })).toBeInTheDocument();
    expect(within(strip).getByRole('group', { name: 'Photo 1, ready' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Post' }));

    expect(await screen.findByText('Posted')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    const card = await screen.findByRole('article', { name: /blue umbrella/ });
    expect(within(card).getByText('Anonymous')).toBeInTheDocument();
    const photos = within(card).getByRole('group', { name: 'Photos, 1 of 2' });
    expect(within(photos).getAllByRole('img').map((img) => img.getAttribute('alt'))).toEqual(['Photo 1 of 2', 'Photo 2 of 2']);
    expect(within(card).queryByText('E23BBAU0107')).not.toBeInTheDocument();
  });

  it('removes photos; removing the last one drops the attachment', async () => {
    const api = createMockApi({ signedIn: true });
    const { user } = renderApp({ path: '/compose', api });
    await user.type(await screen.findByLabelText('Post text'), 'Sunset from the hostel roof');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Meme' }));
    await user.upload(screen.getByTestId('photo-input'), [png('one'), png('two')]);
    await screen.findByRole('group', { name: 'Photo 2, ready' });

    await user.click(screen.getByRole('button', { name: 'Remove photo 1' }));
    expect(screen.getByRole('group', { name: 'Photos, 1 of 5' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove photo 1' }));
    expect(screen.queryByRole('group', { name: /^Photos,/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add photos' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('Posted')).toBeInTheDocument();
    const [mine] = await api.feed.mine();
    expect(mine!.media).toBeUndefined();
  });

  it('keeps Post disabled while a photo uploads, and after a failure until it is retried', async () => {
    const api = createMockApi({ signedIn: true });
    const realUpload = api.media.upload;
    let release = () => {};
    api.media.upload = vi.fn()
      .mockImplementationOnce((...args: Parameters<typeof realUpload>) =>
        new Promise((resolve) => { release = () => resolve(realUpload(...args)); }))
      .mockRejectedValueOnce(new ApiError('unavailable', "Couldn't reach Cirxle."))
      .mockImplementation(realUpload);
    const { user } = renderApp({ path: '/compose', api });
    await user.type(await screen.findByLabelText('Post text'), 'Library at night');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Discussion' }));

    await user.upload(screen.getByTestId('photo-input'), png('slow'));
    expect(await screen.findByRole('group', { name: 'Photo 1, uploading' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Uploading…' })).toBeDisabled();
    await act(async () => release());
    expect(await screen.findByRole('group', { name: 'Photo 1, ready' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled();

    await user.upload(screen.getByTestId('photo-input'), png('offline'));
    expect(await screen.findByRole('group', { name: 'Photo 2, failed' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't reach Cirxle.");
    expect(screen.getByRole('button', { name: 'Retry or remove photo' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retry photo 2' }));
    expect(await screen.findByRole('group', { name: 'Photo 2, ready' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled();
  });

  it('takes at most 5 photos', async () => {
    const { user } = renderApp({ path: '/compose' });
    await user.upload(await screen.findByTestId('photo-input'), ['1', '2', '3', '4', '5', '6'].map(png));
    expect(await screen.findByRole('group', { name: 'Photos, 5 of 5' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Photo 6/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeDisabled();
  });

  it('a poll replaces the photos', async () => {
    const { user } = renderApp({ path: '/compose' });
    await user.upload(await screen.findByTestId('photo-input'), png('one'));
    await screen.findByRole('group', { name: 'Photo 1, ready' });
    await user.click(screen.getByRole('button', { name: 'Create a poll' }));
    expect(screen.queryByRole('group', { name: /^Photos,/ })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Poll options' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add photos' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('prepares a video on the phone, uploads it with its cover, and posts it', async () => {
    let finish = () => {};
    videoPrep.run = (_file, onProgress) => new Promise((resolve) => {
      onProgress?.(0.4);
      finish = () => resolve(prepared);
    });
    const { user } = renderApp({ path: '/compose', api: createMockApi({ signedIn: true, videoDurationSec: 42 }) });
    await user.type(await screen.findByLabelText('Post text'), 'Fest rehearsal tonight');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Meme' }));
    await user.upload(screen.getByTestId('video-input'), mov());

    expect(screen.getByRole('button', { name: 'Add video' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('group', { name: 'Video, preparing' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Preparing video…' })).toBeDisabled();
    await act(async () => finish());
    const tile = await screen.findByRole('group', { name: 'Video, ready' });
    expect(within(tile).getByText('0:42')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Post' }));

    expect(await screen.findByText('Posted')).toBeInTheDocument();
    const card = await screen.findByRole('article', { name: /Fest rehearsal/ });
    const video = card.querySelector('video');
    // The uploaded video, shown on its uploaded cover.
    expect(video?.getAttribute('src')).toBeTruthy();
    expect(video?.getAttribute('poster')).toBeTruthy();
    expect(video?.getAttribute('poster')).not.toBe(video?.getAttribute('src'));
    expect(video).toHaveAttribute('preload', 'metadata');
    expect(video).not.toHaveAttribute('autoplay');
    expect(within(card).getByText('0:42')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Play video' })).toBeInTheDocument();
  });

  it('a video that is too long, or a phone that cannot encode, shows why and offers no Retry', async () => {
    const { VideoError } = await vi.importActual<typeof Prepare>('../lib/prepareVideo');
    videoPrep.run = async () => { throw new VideoError('too_long'); };
    const { user } = renderApp({ path: '/compose' });
    await user.type(await screen.findByLabelText('Post text'), 'Whole match');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Meme' }));
    await user.upload(screen.getByTestId('video-input'), mov());

    expect(await screen.findByRole('group', { name: 'Video, failed' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Videos can be up to 2 minutes.');
    expect(screen.queryByRole('button', { name: 'Retry video' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove video' })).toBeEnabled();
    expect(screen.getByRole('button', { name: "Can't use this video" })).toBeDisabled();

    videoPrep.run = async () => { throw new VideoError('unsupported'); };
    await user.upload(screen.getByTestId('video-input'), mov());
    expect(await screen.findByRole('alert')).toHaveTextContent("This phone can't prepare videos yet. Try a photo.");
    expect(screen.queryByRole('button', { name: 'Retry video' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove video' }));
    expect(screen.queryByRole('group', { name: /^Video,/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add video' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled();
  });

  it('retries a failed video upload', async () => {
    videoPrep.run = async () => prepared;
    const api = createMockApi({ signedIn: true });
    const realUpload = api.media.upload;
    api.media.upload = vi.fn(async (...args: Parameters<typeof realUpload>) => {
      if (args[0].type === 'video/mp4' && vi.mocked(api.media.upload).mock.calls.length <= 2) throw new ApiError('unavailable', "Couldn't reach Cirxle.");
      return realUpload(...args);
    });
    const { user } = renderApp({ path: '/compose', api });
    await user.type(await screen.findByLabelText('Post text'), 'Clip');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Flair' })).getByRole('radio', { name: 'Meme' }));
    await user.upload(screen.getByTestId('video-input'), mov());

    expect(await screen.findByRole('group', { name: 'Video, failed' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't reach Cirxle.");
    expect(screen.getByRole('button', { name: 'Retry or remove video' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retry video' }));
    expect(await screen.findByRole('group', { name: 'Video, ready' })).toBeInTheDocument();
    // The cover went up once; only the video was sent again.
    expect(vi.mocked(api.media.upload).mock.calls.map(([file]) => file.type)).toEqual(['image/jpeg', 'video/mp4', 'video/mp4']);
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled();
  });

  it('a video, photos and a poll replace each other', async () => {
    videoPrep.run = async () => prepared;
    const { user } = renderApp({ path: '/compose' });
    await user.upload(await screen.findByTestId('photo-input'), png('one'));
    await screen.findByRole('group', { name: 'Photo 1, ready' });

    await user.upload(screen.getByTestId('video-input'), mov());
    expect(await screen.findByRole('group', { name: 'Video, ready' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Photos,/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add photos' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: 'Create a poll' }));
    expect(screen.queryByRole('group', { name: /^Video,/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add video' })).toHaveAttribute('aria-pressed', 'false');

    await user.upload(screen.getByTestId('video-input'), mov());
    expect(await screen.findByRole('group', { name: 'Video, ready' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Poll options' })).not.toBeInTheDocument();
    await user.upload(screen.getByTestId('photo-input'), png('two'));
    expect(await screen.findByRole('group', { name: 'Photo 1, ready' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Video,/ })).not.toBeInTheDocument();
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
