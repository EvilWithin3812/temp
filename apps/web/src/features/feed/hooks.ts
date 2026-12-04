import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { NEW_POSTS_POLL_MS, type CreatePostInput, type CreateReplyInput, type FeedPage, type Post, type Reply } from '@circle/shared';
import { ApiError, useApi, type FeedQuery, type ReplySort } from '../../api';
import { LIVE_QUERY } from '../../lib/live';
import { qk } from '../queryKeys';

/** The feed, 20 posts per page. `fetchNextPage` loads the next 20 (from the last page's cursor). */
export function useFeed(query: FeedQuery) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: qk.feed(query),
    queryFn: ({ pageParam }) => api.feed.list(query, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/**
 * "New posts ↑": while the Feed is open, asks every 30 s (paused while the tab is hidden) how many
 * posts arrived after the first page was read (`asOf`, the server's clock, so a phone's clock
 * doesn't matter and Hot's later pages don't count). Not while searching. The feed never changes
 * by itself: `show()` reloads it from the first page, which also resets the count.
 */
export function useNewPosts(query: FeedQuery, since: string | undefined) {
  const api = useApi();
  const qc = useQueryClient();
  const enabled = since !== undefined && !query.q;
  const count = useQuery({
    queryKey: qk.newPosts(query.flair, since ?? ''),
    queryFn: () => api.feed.newCount({ flair: query.flair }, since!),
    enabled,
    refetchInterval: NEW_POSTS_POLL_MS,
  });
  return {
    count: enabled ? count.data ?? 0 : 0,
    show: () => void qc.resetQueries({ queryKey: qk.feed(query), exact: true }),
  };
}

type FeedCache = InfiniteData<FeedPage, string | undefined>;

/** Apply `edit` to the posts of every loaded page of every cached feed. */
function editFeedPages(posts: (list: Post[]) => Post[]) {
  return (data: FeedCache | undefined): FeedCache | undefined =>
    data && { ...data, pages: data.pages.map((page) => ({ ...page, posts: posts(page.posts) })) };
}

export function usePost(postId: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.post(postId), queryFn: () => api.feed.get(postId) });
}

export function useReplies(postId: string, sort: ReplySort) {
  const api = useApi();
  return useQuery({ queryKey: qk.replies(postId, sort), queryFn: () => api.feed.replies(postId, sort) });
}

/** Write a fresh post into every cached list (feed pages, Saved, my posts) and its detail. */
function usePostCacheWriter() {
  const qc = useQueryClient();
  return (post: Post) => {
    const replace = (list: Post[]) => list.map((p) => (p.id === post.id ? post : p));
    qc.setQueryData(qk.post(post.id), post);
    qc.setQueriesData<FeedCache>({ queryKey: qk.feed() }, editFeedPages(replace));
    qc.setQueryData<Post[]>(qk.savedPosts, (list) => list && replace(list));
    qc.setQueryData<Post[]>(qk.myPosts, (list) => list && replace(list));
  };
}

/** Upvote on or off (the opposite of what the post shows now). */
export function useSetUpvote() {
  const api = useApi();
  const write = usePostCacheWriter();
  return useMutation({ mutationFn: (post: Post) => api.feed.setUpvote(post.id, !post.upvotedByMe), onSuccess: write });
}

/** Save on or off; the Saved list refetches since its membership changed. */
export function useSetSaved() {
  const api = useApi();
  const qc = useQueryClient();
  const write = usePostCacheWriter();
  return useMutation({
    mutationFn: ({ postId, saved }: { postId: string; saved: boolean }) => api.feed.setSaved(postId, saved),
    onSuccess: (post) => {
      write(post);
      void qc.invalidateQueries({ queryKey: qk.savedPosts });
    },
  });
}

/** Delete my own post: gone from every cached feed page, Saved, my posts and its detail. */
export function useRemovePost() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (postId: string) => api.feed.remove(postId),
    onSuccess: (_, postId) => {
      qc.setQueriesData<FeedCache>({ queryKey: qk.feed() }, editFeedPages((list) => list.filter((p) => p.id !== postId)));
      qc.removeQueries({ queryKey: qk.post(postId) });
      void qc.invalidateQueries({ queryKey: qk.savedPosts });
      void qc.invalidateQueries({ queryKey: qk.myPosts });
    },
  });
}

/** One final vote. On `conflict` (already voted, or the poll closed) the post refetches to show where it stands. */
export function useVote() {
  const api = useApi();
  const qc = useQueryClient();
  const write = usePostCacheWriter();
  return useMutation({
    mutationFn: ({ postId, optionId }: { postId: string; optionId: string }) => api.feed.vote(postId, optionId),
    onSuccess: write,
    onError: (err, { postId }) => {
      if (!(err instanceof ApiError) || err.code !== 'conflict') return;
      void qc.invalidateQueries({ queryKey: qk.post(postId) });
      void qc.invalidateQueries({ queryKey: qk.feed() });
    },
  });
}

export function useCreatePost() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePostInput) => api.feed.create(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.feed() });
      void qc.invalidateQueries({ queryKey: qk.myPosts });
    },
  });
}

/** Reply to the post or to a reply; the thread and the post's reply count refetch. */
export function useCreateReply(postId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReplyInput) => api.feed.reply(postId, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.replies(postId) });
      void qc.invalidateQueries({ queryKey: qk.post(postId) });
    },
  });
}

/** Upvote on or off (the opposite of what the reply shows now). */
export function useSetReplyUpvote(postId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reply: Reply) => api.feed.setReplyUpvote(postId, reply.id, !reply.upvotedByMe),
    onSuccess: (reply) =>
      qc.setQueriesData<Reply[]>({ queryKey: qk.replies(postId) }, (list) => list?.map((r) => (r.id === reply.id ? reply : r))),
  });
}

/** Delete my own reply: it disappears and replies under it stay, so the thread refetches. */
export function useRemoveReply(postId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (replyId: string) => api.feed.removeReply(postId, replyId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.replies(postId) });
      void qc.invalidateQueries({ queryKey: qk.post(postId) });
    },
  });
}

export function useNotifications() {
  const api = useApi();
  return useQuery({ queryKey: qk.notifications, queryFn: () => api.notifications.list(), ...LIVE_QUERY });
}

export function useMarkNotificationsRead() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.notifications.markAllRead(),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}
