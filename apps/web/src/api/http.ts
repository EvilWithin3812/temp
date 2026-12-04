import {
  adminActivity, adminOverview, adminPeople, adminSystem, authSession, conversation, dmMessage, feedPage, listing, lostItem, match, me as meSchema, mediaReady, newPostsCount, notification, notificationSettings, post, reply,
  matchChat, matchChatMessage, ride, rideChat, rideChatMessage, uploadTicket, type AuthSession, type CreateUploadInput, type MediaPurpose,
  type ConfirmDetailsInput, type CreateListingInput, type CreateLostItemInput, type CreateMatchInput, type CreatePostInput,
  type CreateReplyInput, type CreateRideInput,
} from '@circle/shared';
import { getDevUser } from './devUser';
import type { ApiErrorCode, CircleApi } from './types';
import { ApiError } from './types';

/** Anything with a Zod-style `safeParse` (the shared schemas, or the small guards below). */
interface Parser<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}
const arrayOf = <T,>(item: Parser<T>): Parser<T[]> => ({
  safeParse: (value) => {
    if (!Array.isArray(value)) return { success: false };
    const out: T[] = [];
    for (const v of value) {
      const r = item.safeParse(v);
      if (!r.success) return { success: false };
      out.push(r.data);
    }
    return { success: true, data: out };
  },
});
const stringFields = <K extends string>(...keys: K[]): Parser<Record<K, string>> => ({
  safeParse: (value) => {
    if (typeof value !== 'object' || value === null) return { success: false };
    const rec = value as Record<string, unknown>;
    if (!keys.every((k) => typeof rec[k] === 'string')) return { success: false };
    return { success: true, data: Object.fromEntries(keys.map((k) => [k, rec[k]])) as Record<K, string> };
  },
});
/** For replies with no body we read (204: sign out, sports and ride decisions, deleting a post or a reply, marking the bell read). */
const ignored: Parser<void> = { safeParse: () => ({ success: true, data: undefined }) };

const KNOWN_CODES = new Set<ApiErrorCode>(['not_found', 'forbidden', 'invalid', 'unavailable', 'conflict', 'unauthorized', 'rate_limited']);

/** Fallback when an error body has no code we know (e.g. the server's `internal`). */
function codeForStatus(status: number): ApiErrorCode {
  if (status === 400 || status === 422) return 'invalid';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limited';
  return 'unavailable';
}

/** Server error (`{ error: { code } }`) → the client's `ApiError` code. */
export function toApiErrorCode(serverCode: unknown, status: number): ApiErrorCode {
  return KNOWN_CODES.has(serverCode as ApiErrorCode) ? (serverCode as ApiErrorCode) : codeForStatus(status);
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try { return JSON.parse(text) as unknown; } catch { return undefined; }
}

/**
 * JSON request against the Circle API. The session is an httpOnly cookie set by the API, so every
 * request sends credentials and the web app never sees a token. `X-Dev-User` goes along only when
 * a dev "Testing as" user is picked (the server ignores it outside AUTH_MODE=dev). The reply is
 * validated with the shared schema, so a contract mismatch surfaces as `unavailable`.
 */
/** Sends a request with the session cookie (and `X-Dev-User` when a dev user is picked). Throws `ApiError` on failure. */
async function send(url: string, init: { method: string; headers?: Record<string, string>; body?: BodyInit }): Promise<Response> {
  // Local development only: a live build never sends X-Dev-User (and drops this code).
  const devUser = import.meta.env.DEV ? getDevUser() : null;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: { ...init.headers, ...(devUser ? { 'X-Dev-User': devUser } : {}) },
    });
  } catch {
    throw new ApiError('unavailable', "Couldn't reach Cirxle.");
  }
  if (!res.ok) {
    const error = ((await readJson(res)) as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
    throw new ApiError(toApiErrorCode(error?.code, res.status), typeof error?.message === 'string' ? error.message : `Request failed (${res.status}).`);
  }
  return res;
}

function makeRequest(baseUrl: string) {
  const root = baseUrl.replace(/\/+$/, '');
  return async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, schema: Parser<T>, body?: unknown): Promise<T> {
    const res = await send(`${root}${path}`, {
      method,
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await readJson(res);
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new ApiError('unavailable', `Unexpected reply from ${method} ${path}`);
    return parsed.data;
  };
}

/** The error message in a reply body (`{ error: { code, message } }`), if any. */
function errorBody(text: string): { code?: unknown; message?: unknown } | undefined {
  try { return (JSON.parse(text) as { error?: { code?: unknown; message?: unknown } }).error; } catch { return undefined; }
}

/**
 * Sends a file to an upload link with exactly the ticket's headers, nothing else: no cookies, no
 * `X-Dev-User`. On AWS the link is a presigned S3 URL on another origin and its signature is the
 * only permission; locally it's the API's same-origin `/api/media/local-upload/…`. XHR rather
 * than fetch, because only XHR reports upload progress.
 */
function putFile(url: string, headers: Record<string, string>, body: Blob, noun: string, onProgress?: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
      };
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      const error = errorBody(xhr.responseText);
      reject(new ApiError(toApiErrorCode(error?.code, xhr.status), typeof error?.message === 'string' ? error.message : `Couldn't upload the ${noun}. Try again.`));
    };
    xhr.onerror = () => reject(new ApiError('unavailable', `Couldn't upload the ${noun}. Check your connection.`));
    xhr.send(body);
  });
}

/** What an upload is, from the file's type: an MP4 (the phone-made video copy) is a video, anything else a JPEG photo. */
function uploadInput(file: Blob, purpose: MediaPurpose): CreateUploadInput {
  if (file.type !== 'video/mp4') return { kind: 'photo', contentType: 'image/jpeg', bytes: file.size, purpose };
  if (purpose !== 'post') throw new ApiError('invalid', 'Videos go with feed posts only.');
  return { kind: 'video', contentType: 'video/mp4', bytes: file.size, purpose };
}

/** Dev accounts the local backend accepts in `X-Dev-User` (only when it runs with AUTH_MODE=dev). */
export interface DevAccount {
  enrollment: string;
  name: string;
}

export function devAccounts(baseUrl: string): Promise<DevAccount[]> {
  return makeRequest(baseUrl)('GET', '/dev/accounts', arrayOf(stringFields('enrollment', 'name')));
}

/** Real HTTP client against VITE_API_URL: every module of the contract, nothing mocked. */
export function createHttpApi(baseUrl: string): CircleApi {
  const request = makeRequest(baseUrl);
  const root = baseUrl.replace(/\/+$/, '');
  const id = encodeURIComponent;
  const getSession = (): Promise<AuthSession> => request('GET', '/auth/session', authSession);

  return {
    auth: {
      getMe: async () => {
        const session = await getSession();
        return session.status === 'active' ? session.me : null;
      },
      getPendingDetails: async () => {
        const session = await getSession();
        return session.status === 'pending' ? session.details : null;
      },
      microsoft: { kind: 'redirect', url: `${root}/auth/microsoft/start` },
      confirmDetails: (input: ConfirmDetailsInput) => request('POST', '/auth/confirm', meSchema, input),
      signOut: () => request('POST', '/auth/signout', ignored),
      signOutEverywhere: () => request('POST', '/auth/signout-all', ignored),
    },
    feed: {
      list: ({ sort, flair, q }, cursor) => {
        const params = new URLSearchParams({ sort });
        if (flair !== 'all') params.set('flair', flair);
        if (q) params.set('q', q);
        if (cursor) params.set('cursor', cursor);
        return request('GET', `/feed/posts?${params}`, feedPage);
      },
      get: (postId) => request('GET', `/feed/posts/${id(postId)}`, post),
      create: (input: CreatePostInput) => request('POST', '/feed/posts', post, input),
      setUpvote: (postId, upvoted) => request(upvoted ? 'PUT' : 'DELETE', `/feed/posts/${id(postId)}/upvote`, post),
      setSaved: (postId, saved) => request(saved ? 'PUT' : 'DELETE', `/feed/posts/${id(postId)}/save`, post),
      remove: (postId) => request('DELETE', `/feed/posts/${id(postId)}`, ignored),
      saved: () => request('GET', '/feed/saved', arrayOf(post)),
      mine: () => request('GET', '/feed/mine', arrayOf(post)),
      newCount: async ({ flair }, since) => {
        const params = new URLSearchParams({ since });
        if (flair !== 'all') params.set('flair', flair);
        return (await request('GET', `/feed/posts/new-count?${params}`, newPostsCount)).count;
      },
      vote: (postId, optionId) => request('POST', `/feed/posts/${id(postId)}/vote`, post, { optionId }),
      replies: (postId, sort) => request('GET', `/feed/posts/${id(postId)}/replies?${new URLSearchParams({ sort })}`, arrayOf(reply)),
      reply: (postId, input: CreateReplyInput) => request('POST', `/feed/posts/${id(postId)}/replies`, reply, input),
      setReplyUpvote: (postId, replyId, upvoted) =>
        request(upvoted ? 'PUT' : 'DELETE', `/feed/posts/${id(postId)}/replies/${id(replyId)}/upvote`, reply),
      removeReply: (postId, replyId) => request('DELETE', `/feed/posts/${id(postId)}/replies/${id(replyId)}`, ignored),
    },
    notifications: {
      list: () => request('GET', '/notifications', arrayOf(notification)),
      markAllRead: () => request('POST', '/notifications/read', ignored),
    },
    rides: {
      list: () => request('GET', '/rides', arrayOf(ride)),
      get: (rideId) => request('GET', `/rides/${id(rideId)}`, ride),
      create: (input: CreateRideInput) => request('POST', '/rides', ride, input),
      requestSeat: (rideId) => request('POST', `/rides/${id(rideId)}/requests`, stringFields('conversationId')),
      decideRequest: (requestId, decision) => request('POST', `/rides/requests/${id(requestId)}/${decision}`, ignored),
      withdrawRequest: (requestId) => request('POST', `/rides/requests/${id(requestId)}/withdraw`, ignored),
      removeRider: (requestId) => request('POST', `/rides/requests/${id(requestId)}/remove`, ignored),
      leave: (rideId) => request('POST', `/rides/${id(rideId)}/leave`, ignored),
      mine: () => request('GET', '/rides/mine', arrayOf(ride)),
      chats: () => request('GET', '/rides/chats', arrayOf(rideChat)),
      chat: (rideId) => request('GET', `/rides/${id(rideId)}/chat`, rideChat),
      chatMessages: (rideId) => request('GET', `/rides/${id(rideId)}/chat/messages`, arrayOf(rideChatMessage)),
      sendChat: (rideId, text) => request('POST', `/rides/${id(rideId)}/chat/messages`, rideChatMessage, { text }),
    },
    market: {
      list: () => request('GET', '/market/listings', arrayOf(listing)),
      create: (input: CreateListingInput) => request('POST', '/market/listings', listing, input),
      markSold: (listingId) => request('POST', `/market/listings/${id(listingId)}/sold`, listing),
      messageSeller: (listingId) =>
        request('POST', `/market/listings/${id(listingId)}/conversation`, stringFields('conversationId')),
    },
    messages: {
      list: () => request('GET', '/messages', arrayOf(conversation)),
      get: (conversationId) => request('GET', `/messages/${id(conversationId)}`, conversation),
      messages: (conversationId) => request('GET', `/messages/${id(conversationId)}/messages`, arrayOf(dmMessage)),
      send: (conversationId, text) => request('POST', `/messages/${id(conversationId)}/messages`, dmMessage, { text }),
      hide: (conversationId) => request('DELETE', `/messages/${id(conversationId)}`, ignored),
      restore: (conversationId) => request('POST', `/messages/${id(conversationId)}/restore`, ignored),
    },
    sports: {
      list: () => request('GET', '/sports/matches', arrayOf(match)),
      create: (input: CreateMatchInput) => request('POST', '/sports/matches', match, input),
      requestToJoin: (matchId) => request('POST', `/sports/matches/${id(matchId)}/requests`, stringFields('conversationId')),
      messageOrganizer: (matchId) =>
        request('POST', `/sports/matches/${id(matchId)}/conversation`, stringFields('conversationId')),
      decideRequest: (requestId, decision) => request('POST', `/sports/requests/${id(requestId)}/${decision}`, ignored),
      withdrawRequest: (requestId) => request('POST', `/sports/requests/${id(requestId)}/withdraw`, ignored),
      get: (matchId) => request('GET', `/sports/matches/${id(matchId)}`, match),
      removePlayer: (requestId) => request('POST', `/sports/requests/${id(requestId)}/remove`, ignored),
      leave: (matchId) => request('POST', `/sports/matches/${id(matchId)}/leave`, ignored),
      mine: () => request('GET', '/sports/mine', arrayOf(match)),
      chats: () => request('GET', '/sports/chats', arrayOf(matchChat)),
      chat: (matchId) => request('GET', `/sports/matches/${id(matchId)}/chat`, matchChat),
      chatMessages: (matchId) => request('GET', `/sports/matches/${id(matchId)}/chat/messages`, arrayOf(matchChatMessage)),
      sendChat: (matchId, text) => request('POST', `/sports/matches/${id(matchId)}/chat/messages`, matchChatMessage, { text }),
    },
    lostFound: {
      list: () => request('GET', '/lost/items', arrayOf(lostItem)),
      get: (itemId) => request('GET', `/lost/items/${id(itemId)}`, lostItem),
      create: (input: CreateLostItemInput) => request('POST', '/lost/items', lostItem, input),
      resolve: (itemId) => request('POST', `/lost/items/${id(itemId)}/resolve`, lostItem),
      contact: (itemId, answer) =>
        request('POST', `/lost/items/${id(itemId)}/conversation`, stringFields('conversationId'), answer ? { answer } : {}),
    },
    media: {
      upload: async (file, purpose, onProgress) => {
        const input = uploadInput(file, purpose);
        const ticket = await request('POST', '/media/uploads', uploadTicket, input);
        // A relative link (local API) is on the API's origin, which may not be the page's.
        const uploadUrl = new URL(ticket.uploadUrl, new URL(root, window.location.href)).href;
        await putFile(uploadUrl, ticket.headers, file, input.kind, onProgress);
        return request('POST', `/media/${id(ticket.mediaId)}/complete`, mediaReady);
      },
    },
    me: {
      updateVisibility: (patch) => request('PUT', '/me/visibility', meSchema, patch),
      notificationSettings: () => request('GET', '/me/notification-settings', notificationSettings),
      updateNotificationSettings: (patch) => request('PUT', '/me/notification-settings', notificationSettings, patch),
    },
    admin: {
      overview: (range) => request('GET', `/admin/overview?${new URLSearchParams({ range })}`, adminOverview),
      people: (query) => {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value));
        return request('GET', `/admin/people?${params}`, adminPeople);
      },
      activity: (range) => request('GET', `/admin/activity?${new URLSearchParams({ range })}`, adminActivity),
      system: () => request('GET', '/admin/system', adminSystem),
    },
  };
}
