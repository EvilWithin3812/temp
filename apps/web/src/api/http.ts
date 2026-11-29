import { authSession, me as meSchema, type AuthSession, type ConfirmDetailsInput } from '@circle/shared';
import type { ApiErrorCode, CircleApi } from './types';
import { ApiError } from './types';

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

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try { return JSON.parse(text) as unknown; } catch { return undefined; }
}

/**
 * Real HTTP client against VITE_API_URL. The session is an httpOnly cookie set by the API, so
 * every request sends credentials and the web app never sees a token.
 * Only `auth` is implemented; every other module reports `unavailable` until its API exists.
 */
export function createHttpApi(baseUrl: string): CircleApi {
  const request = async (method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> => {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        credentials: 'include',
        headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('unavailable', "Couldn't reach Circle.");
    }
    const data = await readJson(res);
    if (!res.ok) {
      const error = (data as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
      const code = KNOWN_CODES.has(error?.code as ApiErrorCode) ? (error!.code as ApiErrorCode) : codeForStatus(res.status);
      throw new ApiError(code, typeof error?.message === 'string' ? error.message : `Request failed (${res.status}).`);
    }
    return data;
  };

  const getSession = async (): Promise<AuthSession> => {
    const parsed = authSession.safeParse(await request('GET', '/auth/session'));
    if (!parsed.success) throw new ApiError('unavailable', 'Unexpected session response.');
    return parsed.data;
  };

  const unavailable = (): never => {
    throw new ApiError('unavailable', `The Circle API at ${baseUrl} is not available yet.`);
  };
  const stub = <T extends object>(keys: Array<keyof T>): T =>
    Object.fromEntries(keys.map((k) => [k, async () => unavailable()])) as T;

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
      microsoft: { kind: 'redirect', url: `${baseUrl}/auth/microsoft/start` },
      confirmDetails: async (input: ConfirmDetailsInput) => {
        const parsed = meSchema.safeParse(await request('POST', '/auth/confirm', input));
        if (!parsed.success) throw new ApiError('unavailable', 'Unexpected response.');
        return parsed.data;
      },
      signOut: async () => { await request('POST', '/auth/signout'); },
      signOutEverywhere: async () => { await request('POST', '/auth/signout-all'); },
    },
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
