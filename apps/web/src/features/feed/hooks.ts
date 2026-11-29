import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreatePostInput, CreateReplyInput, Post, Reply } from '@circle/shared';
import { useApi, type FeedQuery, type PostAction, type ReplySort } from '../../api';
import { qk } from '../queryKeys';

export function useFeed(query: FeedQuery) {
  const api = useApi();
  return useQuery({ queryKey: qk.feed(query), queryFn: () => api.feed.list(query) });
}

export function usePost(postId: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.post(postId), queryFn: () => api.feed.get(postId) });
}

export function useReplies(postId: string, sort: ReplySort) {
  const api = useApi();
  return useQuery({ queryKey: qk.replies(postId, sort), queryFn: () => api.feed.replies(postId, sort) });
}

/** Write a fresh post into every cached list and its detail. */
function usePostCacheWriter() {
  const qc = useQueryClient();
  return (post: Post) => {
    qc.setQueryData(qk.post(post.id), post);
    qc.setQueriesData<Post[]>({ queryKey: qk.feed() }, (list) => list?.map((p) => (p.id === post.id ? post : p)));
  };
}

export function useToggleUpvote() {
  const api = useApi();
  const write = usePostCacheWriter();
  return useMutation({ mutationFn: (postId: string) => api.feed.toggleUpvote(postId), onSuccess: write });
}

export function useVote() {
  const api = useApi();
  const write = usePostCacheWriter();
  return useMutation({
    mutationFn: ({ postId, optionId }: { postId: string; optionId: string }) => api.feed.vote(postId, optionId),
    onSuccess: write,
  });
}

export function usePostAction() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ postId, action }: { postId: string; action: PostAction }) => api.feed.act(postId, action),
    onSuccess: (_, { postId, action }) => {
      if (action !== 'save') qc.setQueriesData<Post[]>({ queryKey: qk.feed() }, (list) => list?.filter((p) => p.id !== postId));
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

export function useCreateReply() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReplyInput) => api.feed.reply(input),
    onSuccess: (_, input) => {
      void qc.invalidateQueries({ queryKey: qk.replies(input.postId) });
      void qc.invalidateQueries({ queryKey: qk.post(input.postId) });
    },
  });
}

export function useToggleReplyUpvote(postId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (replyId: string) => api.feed.toggleReplyUpvote(postId, replyId),
    onSuccess: (reply) =>
      qc.setQueriesData<Reply[]>({ queryKey: qk.replies(postId) }, (list) => list?.map((r) => (r.id === reply.id ? reply : r))),
  });
}

export function useReportReply(postId: string) {
  const api = useApi();
  return useMutation({ mutationFn: (replyId: string) => api.feed.reportReply(postId, replyId) });
}

export function useNotifications() {
  const api = useApi();
  return useQuery({ queryKey: qk.notifications, queryFn: () => api.notifications.list() });
}

export function useMarkNotificationsRead() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.notifications.markAllRead(),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}
