import type { CircleApi } from './types';
import { ApiError } from './types';

/**
 * Real HTTP client. The backend isn't hosted yet, so every call reports `unavailable`.
 * When the API exists, implement each method with `request()` against VITE_API_URL.
 */
export function createHttpApi(baseUrl: string): CircleApi {
  const unavailable = (): never => {
    throw new ApiError('unavailable', `The Circle API at ${baseUrl} is not available yet.`);
  };
  const stub = <T extends object>(keys: Array<keyof T>): T =>
    Object.fromEntries(keys.map((k) => [k, async () => unavailable()])) as T;

  return {
    auth: stub(['getMe', 'signInWithMicrosoft', 'requestEmailCode', 'verifyEmailCode', 'confirmDetails', 'signOut']),
    feed: stub(['list', 'get', 'create', 'toggleUpvote', 'vote', 'act', 'replies', 'reply', 'toggleReplyUpvote', 'reportReply']),
    notifications: stub(['list', 'markAllRead']),
    rides: stub(['list', 'get', 'create', 'join']),
    market: stub(['list', 'create']),
    sports: stub(['list', 'create', 'join']),
    lostFound: stub(['list', 'create']),
    plans: stub(['list', 'get', 'messages', 'send', 'setMuted', 'leave', 'cancel']),
    me: stub(['updateVisibility', 'myPosts']),
  };
}
