import { TOPICS, topicLabel, type TopicId } from '@circle/shared';

/** The feed's filters live in the URL (`?topic=food&q=kathi`) so back/forward and links keep them. */
export type FeedTopic = TopicId | 'all';

export function parseTopic(raw: string | null): FeedTopic {
  return TOPICS.some((t) => t.id === raw) ? (raw as TopicId) : 'all';
}

export function feedHeading(topic: FeedTopic): { title: string; sub: string } {
  if (topic === 'all') return { title: 'Campus', sub: 'Everything · newest first' };
  const label = topicLabel(topic);
  return { title: label, sub: `Showing ${label.toLowerCase()}` };
}
