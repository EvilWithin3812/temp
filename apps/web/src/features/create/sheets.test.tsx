import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api';
import { createMockApi } from '../../api/mock';
import { mockApiWithAuth, staffMe } from '../../test/fixtures';
import { renderApp } from '../../test/render';

import type * as Shrink from '../../lib/shrinkPhoto';

// jsdom can't decode or draw images: shrinking hands the file back as a JPEG (lib/shrinkPhoto has its own tests).
vi.mock('../../lib/shrinkPhoto', async (importOriginal) => ({
  ...(await importOriginal<typeof Shrink>()),
  shrinkPhoto: async (file: Blob) => new Blob([file], { type: 'image/jpeg' }),
}));

const png = (name: string) => new File([name], `${name}.png`, { type: 'image/png' });

async function openSheet(path: string, button: string, dialog: string) {
  const app = renderApp({ path });
  await app.user.click(await screen.findByRole('button', { name: button }));
  return { ...app, sheet: screen.getByRole('dialog', { name: dialog }) };
}

describe('create sheets', () => {
  describe('New ride', () => {
    it('names what is missing, then posts and lands on the new ride', async () => {
      const { user, router, sheet } = await openSheet('/explore/rides', 'New ride', 'New ride');
      expect(within(sheet).getByRole('button', { name: 'Add a destination' })).toBeDisabled();
      expect(within(sheet).getByText("Pick where you're headed to continue")).toBeInTheDocument();

      await user.click(within(sheet).getByRole('radio', { name: 'Pari Chowk' }));
      expect(within(sheet).getByRole('textbox', { name: 'Where to?' })).toHaveValue('Pari Chowk');
      expect(within(sheet).getByText(/^To Pari Chowk · /)).toBeInTheDocument();
      await user.click(within(sheet).getByRole('button', { name: 'More seats' }));
      expect(within(sheet).getByText(/· 4 seats$/)).toBeInTheDocument();

      await user.click(within(sheet).getByRole('button', { name: 'Post ride' }));
      expect(await screen.findByRole('heading', { level: 1, name: 'To Pari Chowk' })).toBeInTheDocument();
      expect(router.state.location.pathname).toMatch(/^\/rides\/.+/);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // No group chat any more: seat requests arrive as DMs.
      expect(screen.getByRole('status')).toHaveTextContent('Ride posted. Seat requests will come to your Messages.');
      expect(screen.getByRole('status')).not.toHaveTextContent(/chat/i);
      // The owner gets Edit and their seat requests instead of Ask for a seat.
      expect(await screen.findByRole('button', { name: 'Seat requests' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Join ride' })).not.toBeInTheDocument();
      // 4 seats for others + the owner: 4 left.
      expect(screen.getByText('4 left')).toBeInTheDocument();
      const going = screen.getByRole('region', { name: 'Going' });
      expect(within(going).getByText('Kabir')).toBeInTheDocument();
    });

    it('switches between a 30-min window and an exact time', async () => {
      const { user, sheet } = await openSheet('/explore/rides', 'New ride', 'New ride');
      expect(within(sheet).getByText('A window makes it easier for people to say yes.')).toBeInTheDocument();
      await user.click(within(sheet).getByRole('button', { name: 'Exact time instead' }));
      expect(within(sheet).getByText('Riders will expect you right on time.')).toBeInTheDocument();
      await user.click(within(sheet).getByRole('radio', { name: 'Coming back' }));
      expect(within(sheet).getByRole('textbox', { name: 'Coming back from' })).toBeInTheDocument();
    });

    it('keeps the sheet open and shows the error when posting fails', async () => {
      const api = createMockApi({ signedIn: true });
      api.rides.create = () => Promise.reject(new ApiError('unavailable', 'Rides are down. Try again soon.'));
      const { user } = renderApp({ path: '/explore/rides', api });
      await user.click(await screen.findByRole('button', { name: 'New ride' }));
      const sheet = screen.getByRole('dialog', { name: 'New ride' });
      await user.type(within(sheet).getByRole('textbox', { name: 'Where to?' }), 'Pari Chowk');
      await user.click(within(sheet).getByRole('button', { name: 'Post ride' }));
      expect(await within(sheet).findByRole('alert')).toHaveTextContent('Rides are down. Try again soon.');
      expect(within(sheet).getByRole('button', { name: 'Post ride' })).toBeEnabled();
    });
  });

  describe('Sell something', () => {
    it('names what is missing, shows the enrollment number, then lists', async () => {
      const { user, sheet } = await openSheet('/explore/sell', 'Sell something', 'Sell something');
      expect(within(sheet).getByText('E23BBAU0107')).toBeInTheDocument();
      expect(within(sheet).getByText(/never anonymous/)).toBeInTheDocument();
      const primary = () => within(sheet).getByRole('button', { name: /^(Add a title|Set a price|Pick a category|Pick the condition|List item)$/ });

      expect(primary()).toHaveTextContent('Add a title');
      expect(primary()).toBeDisabled();
      await user.type(within(sheet).getByRole('textbox', { name: 'What are you selling?' }), 'Desk lamp');
      expect(primary()).toHaveTextContent('Set a price');
      await user.type(within(sheet).getByRole('textbox', { name: 'Price' }), '₹4a50');
      expect(within(sheet).getByRole('textbox', { name: 'Price' })).toHaveValue('450');
      expect(primary()).toHaveTextContent('Pick a category');
      await user.click(within(sheet).getByRole('radio', { name: 'Hostel stuff' }));
      expect(primary()).toHaveTextContent('Pick the condition');
      await user.click(within(sheet).getByRole('radio', { name: 'Good' }));
      await user.upload(within(sheet).getByTestId('photo-input'), png('lamp'));
      expect(within(sheet).getByText('₹450 · Hostel stuff · Good · 1 photo')).toBeInTheDocument();
      expect(await within(sheet).findByRole('group', { name: 'Photo 1, ready' })).toBeInTheDocument();
      expect(within(sheet).getByText('COVER')).toBeInTheDocument();

      await user.click(primary());
      const item = await screen.findByRole('listitem', { name: 'Desk lamp' });
      // The uploaded photo is the card's cover (the mock serves it from an object URL).
      expect(within(item).getByRole('img', { name: 'Desk lamp' })).toHaveAttribute('src', expect.stringMatching(/^(blob:|\/media\/)/));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Listed. Buyers can message you.');
      expect(within(item).getByText('E23BBAU0107')).toBeInTheDocument();
      expect(within(item).getByRole('button', { name: 'Mark as sold' })).toBeInTheDocument();
    });

    it("tells staff they can't list (no enrollment number) and keeps the button disabled", async () => {
      const { user } = renderApp({ path: '/explore/sell', api: mockApiWithAuth({ getMe: async () => staffMe }) });
      await user.click(await screen.findByRole('button', { name: 'Sell something' }));
      const sheet = screen.getByRole('dialog', { name: 'Sell something' });
      expect(within(sheet).getByText(/staff and faculty accounts don't have one/)).toBeInTheDocument();
      await user.type(within(sheet).getByRole('textbox', { name: 'What are you selling?' }), 'Desk lamp');
      expect(within(sheet).getByRole('button', { name: 'Students only for now' })).toBeDisabled();
    });

    it('allows at most 5 photos', async () => {
      const { user, sheet } = await openSheet('/explore/sell', 'Sell something', 'Sell something');
      await user.upload(within(sheet).getByTestId('photo-input'), png('1'));
      await user.upload(within(sheet).getByTestId('photo-input'), ['2', '3', '4', '5', '6'].map(png));
      expect(await within(sheet).findByRole('group', { name: 'Photo 5, ready' })).toBeInTheDocument();
      expect(within(sheet).getByRole('group', { name: 'Photos, 5 of 5' })).toBeInTheDocument();
      expect(within(sheet).getByRole('button', { name: 'Add more' })).toBeDisabled();
      await user.click(within(sheet).getByRole('button', { name: 'Remove photo 5' }));
      expect(within(sheet).getByRole('button', { name: 'Add more' })).toBeEnabled();
    });

    it("doesn't list until every photo has uploaded", async () => {
      const api = createMockApi({ signedIn: true });
      api.media.upload = () => new Promise(() => {}); // never finishes
      const { user } = renderApp({ path: '/explore/sell', api });
      await user.click(await screen.findByRole('button', { name: 'Sell something' }));
      const sheet = screen.getByRole('dialog', { name: 'Sell something' });
      await user.type(within(sheet).getByRole('textbox', { name: 'What are you selling?' }), 'Desk lamp');
      await user.type(within(sheet).getByRole('textbox', { name: 'Price' }), '450');
      await user.click(within(sheet).getByRole('radio', { name: 'Hostel stuff' }));
      await user.click(within(sheet).getByRole('radio', { name: 'Good' }));
      await user.upload(within(sheet).getByTestId('photo-input'), png('lamp'));
      expect(await within(sheet).findByRole('group', { name: 'Photo 1, uploading' })).toBeInTheDocument();
      expect(within(sheet).getByRole('button', { name: 'Uploading…' })).toBeDisabled();
    });
  });

  describe('Lost or found', () => {
    it('is anonymous by default', async () => {
      const { sheet } = await openSheet('/explore/lost', 'Post item', 'Lost or found');
      expect(within(sheet).getByRole('switch', { name: /Post anonymously/ })).toHaveAttribute('aria-checked', 'true');
    });

    it('names what is missing, asks a check question for found items, then posts', async () => {
      const { user, sheet } = await openSheet('/explore/lost', 'Post item', 'Lost or found');
      expect(within(sheet).getByRole('button', { name: 'Say what it is' })).toBeDisabled();

      await user.click(within(sheet).getByRole('radio', { name: /I found something/ }));
      await user.type(within(sheet).getByRole('textbox', { name: 'What did you find?' }), 'Silver ring');
      expect(within(sheet).getByRole('button', { name: 'Say where you found it' })).toBeDisabled();
      expect(within(sheet).queryByRole('radio', { name: 'Mess' })).not.toBeInTheDocument();
      await user.type(within(sheet).getByRole('textbox', { name: 'Where did you find it?' }), 'Mess');
      expect(within(sheet).getByRole('button', { name: 'Write the check question' })).toBeDisabled();
      await user.type(within(sheet).getByRole('textbox', { name: 'Check question' }), 'What is engraved inside?');
      expect(within(sheet).getByText('Found: Silver ring · Mess · today')).toBeInTheDocument();

      await user.click(within(sheet).getByRole('button', { name: 'Post found item' }));
      expect(await screen.findByRole('heading', { name: 'Silver ring' })).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Found item posted');
      expect(screen.getByText('FOUND')).toBeInTheDocument();
      expect(screen.getByText('Anonymous')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Returned to owner' })).toBeInTheDocument();
    });
  });

  describe('Find players', () => {
    it('picks a sport from all 12, shows Need N live, and posts', async () => {
      const { user, sheet } = await openSheet('/explore/sports', 'Find players', 'Find players');
      const sport = within(sheet).getByRole('combobox', { name: 'Sport' });
      expect(within(sport).getAllByRole('option')).toHaveLength(12);
      expect(within(sheet).getByText('Need 2')).toBeInTheDocument();

      await user.selectOptions(sport, 'Football');
      expect(within(sheet).getByText('Need 8')).toBeInTheDocument();
      await user.click(within(sheet).getByRole('button', { name: 'More already in' }));
      expect(within(sheet).getByText('Need 7')).toBeInTheDocument();
      expect(within(sheet).getByText(/^Football · .* · need 7$/)).toBeInTheDocument();

      await user.click(within(sheet).getByRole('button', { name: 'Post match' }));
      // The seeded football match needs 3; ours needs 7 and we're already in it.
      const ours = (await screen.findByText('Need 7')).closest('li')!;
      expect(ours).toHaveAccessibleName(/^Football, /);
      expect(screen.getByRole('status')).toHaveTextContent('Posted. Requests will come to your Messages.');
      expect(within(ours).queryByRole('button', { name: "I'm in" })).not.toBeInTheDocument();
    });
  });
});
