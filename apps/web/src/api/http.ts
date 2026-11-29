import { conversation, dmMessage, listing, match, type CreateListingInput, type CreateMatchInput } from '@circle/shared';
import { getDevUser } from './devUser';
import type { CircleApi } from './types';
import { ApiError } from './types';

type ApiErrorCode = ApiError['code'];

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

/** A 204 reply: no body to check. */
const noContent: Parser<void> = { safeParse: () => ({ success: true, data: undefined }) };

/** Server error codes (`{ error: { code } }`) → the client's `ApiError` codes. */
const ERROR_CODES: Record<string, ApiErrorCode> = {
  invalid: 'invalid',
  unauthorized: 'forbidden',
  forbidden: 'forbidden',
  not_found: 'not_found',
  conflict: 'conflict',
};

export function toApiErrorCode(serverCode: unknown): ApiErrorCode {
  return (typeof serverCode === 'string' && ERROR_CODES[serverCode]) || 'unavailable';
}

/**
 * JSON request against the Circle API. Validates the reply with the shared Zod schema, so a
 * contract mismatch surfaces as `unavailable` instead of a broken screen.
 */
function makeRequest(baseUrl: string) {
  const root = baseUrl.replace(/\/+$/, '');
  return async function request<T>(method: 'GET' | 'POST', path: string, schema: Parser<T>, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${root}${path}`, {
        method,
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          'X-Dev-User': getDevUser(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('unavailable', `Couldn't reach the Circle API at ${root}.`);
    }
    const json: unknown = await res.json().catch(() => undefined);
    if (!res.ok) {
      const err = (json as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
      const message = typeof err?.message === 'string' ? err.message : `Request failed (${res.status})`;
      throw new ApiError(toApiErrorCode(err?.code), message);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ApiError('unavailable', `Unexpected reply from ${method} ${path}`);
    return parsed.data;
  };
}

/** Dev accounts the local backend accepts in `X-Dev-User` (only when it runs with AUTH_MODE=dev). */
export interface DevAccount {
  enrollment: string;
  name: string;
}

export function devAccounts(baseUrl: string): Promise<DevAccount[]> {
  return makeRequest(baseUrl)('GET', '/dev/accounts', arrayOf(stringFields('enrollment', 'name')));
}

/**
 * Real HTTP client. Buy & Sell (`market`, `messages`) and `sports` talk to the API; every other
 * module isn't built on the backend yet and reports `unavailable` (createApi keeps those on the mock).
 */
export function createHttpApi(baseUrl: string): CircleApi {
  const request = makeRequest(baseUrl);
  const unavailable = (): never => {
    throw new ApiError('unavailable', `The Circle API at ${baseUrl} is not available yet.`);
  };
  const stub = <T extends object>(keys: Array<keyof T>): T =>
    Object.fromEntries(keys.map((k) => [k, async () => unavailable()])) as T;
  const id = encodeURIComponent;

  return {
    auth: stub(['getMe', 'signInWithMicrosoft', 'confirmDetails', 'signOut']),
    feed: stub(['list', 'get', 'create', 'toggleUpvote', 'vote', 'act', 'replies', 'reply', 'toggleReplyUpvote', 'reportReply']),
    notifications: stub(['list', 'markAllRead']),
    rides: stub(['list', 'get', 'create', 'join']),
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
    },
    sports: {
      list: () => request('GET', '/sports/matches', arrayOf(match)),
      create: (input: CreateMatchInput) => request('POST', '/sports/matches', match, input),
      requestToJoin: (matchId) => request('POST', `/sports/matches/${id(matchId)}/requests`, stringFields('conversationId')),
      messageOrganizer: (matchId) =>
        request('POST', `/sports/matches/${id(matchId)}/conversation`, stringFields('conversationId')),
      decideRequest: (requestId, decision) => request('POST', `/sports/requests/${id(requestId)}/${decision}`, noContent),
      withdrawRequest: (requestId) => request('POST', `/sports/requests/${id(requestId)}/withdraw`, noContent),
      mine: () => request('GET', '/sports/mine', arrayOf(match)),
    },
    lostFound: stub(['list', 'create']),
    plans: stub(['list', 'get', 'messages', 'send', 'setMuted', 'leave', 'cancel']),
    me: stub(['updateVisibility', 'myPosts']),
  };
}
