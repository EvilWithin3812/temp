import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NOTIFICATION_KINDS, type Notification } from '@circle/shared';
import { createMockApi } from '../../api/mock';
import { renderApp } from '../../test/render';
import { NOTIFICATION_ICON } from './notificationIcon';

/** One server item per kind; title and body are whatever the server sent. */
const items: Notification[] = NOTIFICATION_KINDS.map((kind, i) => ({
  id: `n${i}`, kind, title: `Title for ${kind}`, body: `Body for ${kind}`, href: `/somewhere/${kind}`,
  createdAt: new Date(Date.now() - (i + 1) * 60_000).toISOString(), read: i % 2 === 0,
}));

function bellApi() {
  const api = createMockApi({ signedIn: true });
  api.notifications.list = async () => items;
  return api;
}

describe('the bell', () => {
  it('has an icon for every kind: replies, polls, upvotes, messages, rides, sports, lost & found', () => {
    expect(Object.keys(NOTIFICATION_ICON).sort()).toEqual([...NOTIFICATION_KINDS].sort());
    expect(NOTIFICATION_ICON).toMatchObject({
      reply_to_post: 'reply', poll_ended: 'poll', post_upvoted: 'up', dm_message: 'chat',
      ride_request: 'car', match_accepted: 'ball', lost_claim: 'pin',
    });
  });

  it("renders each of the 13 kinds with its icon and the server's title and body", async () => {
    const { user } = renderApp({ api: bellApi() });
    await user.click(await screen.findByRole('button', { name: /^Notifications, \d+ new$/ }));
    const links = within(screen.getByRole('dialog', { name: 'Notifications' })).getAllByRole('link');
    expect(links).toHaveLength(NOTIFICATION_KINDS.length);
    links.forEach((link, i) => {
      const { kind } = items[i]!;
      expect(link).toHaveTextContent(`Title for ${kind}`);
      expect(link).toHaveTextContent(`Body for ${kind}`);
      expect(link.querySelector('svg')).toHaveAttribute('data-icon', NOTIFICATION_ICON[kind]);
      expect(link).toHaveAttribute('href', `/somewhere/${kind}`);
    });
  });

  it.each(NOTIFICATION_KINDS)('tapping a %s item opens its href', async (kind) => {
    const { user, router } = renderApp({ api: bellApi() });
    await user.click(await screen.findByRole('button', { name: /^Notifications, \d+ new$/ }));
    await user.click(within(screen.getByRole('dialog', { name: 'Notifications' })).getByRole('link', { name: new RegExp(`Title for ${kind}(?!_)`) }));
    expect(router.state.location.pathname).toBe(`/somewhere/${kind}`);
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument();
  });
});
