import {
  authSession, conversation, dmMessage, listing, match, me as meSchema, type AuthSession, type ConfirmDetailsInput,
  type CreateListingInput, type CreateMatchInput,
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
/** For replies with no body we read (204: sign out, sports decisions). */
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
function makeRequest(baseUrl: string) {
  const root = baseUrl.replace(/\/+$/, '');
  return async function request<T>(method: 'GET' | 'POST', path: string, schema: Parser<T>, body?: unknown): Promise<T> {
    const devUser = getDevUser();
    let res: Response;
    try {
      res = await fetch(`${root}${path}`, {
        method,
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(devUser ? { 'X-Dev-User': devUser } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('unavailable', "Couldn't reach Circle.");
    }
    const data = await readJson(res);
    if (!res.ok) {
      const error = (data as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
      throw new ApiError(toApiErrorCode(error?.code, res.status), typeof error?.message === 'string' ? error.message : `Request failed (${res.status}).`);
    }
    const parsed = schema.safeParse(data);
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
 * Real HTTP client against VITE_API_URL. `auth`, `market`, `messages` and `sports` are the
 * modules the backend has; every other module reports `unavailable` (createApi keeps those on the mock).
 */
export function createHttpApi(baseUrl: string): CircleApi {
  const request = makeRequest(baseUrl);
  const root = baseUrl.replace(/\/+$/, '');
  const unavailable = (): never => {
    throw new ApiError('unavailable', `The Circle API at ${baseUrl} is not available yet.`);
  };
  const stub = <T extends object>(keys: Array<keyof T>): T =>
    Object.fromEntries(keys.map((k) => [k, async () => unavailable()])) as T;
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
      decideRequest: (requestId, decision) => request('POST', `/sports/requests/${id(requestId)}/${decision}`, ignored),
      withdrawRequest: (requestId) => request('POST', `/sports/requests/${id(requestId)}/withdraw`, ignored),
      mine: () => request('GET', '/sports/mine', arrayOf(match)),
    },
    lostFound: stub(['list', 'create']),
    plans: stub(['list', 'get', 'messages', 'send', 'setMuted', 'leave', 'cancel']),
    me: stub(['updateVisibility', 'myPosts']),
  };
}
