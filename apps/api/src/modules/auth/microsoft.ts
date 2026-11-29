import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/**
 * Microsoft identity platform, locked to Bennett's tenant. Server-side authorization-code flow
 * with PKCE as a confidential client. Microsoft's tokens stay inside this file: callers get only
 * the verified claims they need, and nothing here is stored.
 */

export const BENNETT_TENANT_ID = '2c5bdaf4-8ff2-4bd9-bd54-7c50ab219590';
const AUTHORITY = `https://login.microsoftonline.com/${BENNETT_TENANT_ID}`;
export const MICROSOFT_ISSUER = `${AUTHORITY}/v2.0`;
const CLOCK_TOLERANCE_SEC = 60;

/** Verified claims from the id_token. `preferredUsername` is lowercased; null when absent. */
export type MicrosoftClaims = { oid: string; preferredUsername: string | null; name: string | null };

/** A token or exchange problem. `detail` is a fixed code for logs, never data from the token. */
export class MicrosoftRejected extends Error {
  constructor(readonly detail: string) {
    super(`Microsoft sign-in rejected: ${detail}`);
    this.name = 'MicrosoftRejected';
  }
}

export interface MicrosoftClient {
  authorizeUrl(p: { state: string; nonce: string; codeChallenge: string; redirectUri: string }): string;
  /** Exchanges the one-time code for an id_token. */
  redeemCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<string>;
  verifyIdToken(idToken: string, expectedNonce: string): Promise<MicrosoftClaims>;
}

export function createMicrosoftClient(opts: {
  clientId: string;
  clientSecret: string;
  /** Injectable for tests. */
  fetch?: typeof fetch;
  jwks?: JWTVerifyGetKey;
}): MicrosoftClient {
  const doFetch = opts.fetch ?? fetch;
  const jwks = opts.jwks ?? createRemoteJWKSet(new URL(`${AUTHORITY}/discovery/v2.0/keys`));

  return {
    authorizeUrl({ state, nonce, codeChallenge, redirectUri }) {
      const url = new URL(`${AUTHORITY}/oauth2/v2.0/authorize`);
      url.search = new URLSearchParams({
        client_id: opts.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: 'openid profile email',
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      }).toString();
      return url.toString();
    },

    async redeemCode({ code, codeVerifier, redirectUri }) {
      let res: Response;
      try {
        res = await doFetch(`${AUTHORITY}/oauth2/v2.0/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: opts.clientId,
            client_secret: opts.clientSecret,
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
            code_verifier: codeVerifier,
            scope: 'openid profile email',
          }).toString(),
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        throw new MicrosoftRejected('token_unreachable');
      }
      const body = (await res.json().catch(() => null)) as { id_token?: unknown; error?: unknown; error_codes?: unknown } | null;
      if (!res.ok) {
        // Microsoft's error name and AADSTS number (e.g. invalid_client, 7000215) are fixed codes,
        // never identity, and are what tells a bad client secret apart from an expired code.
        const name = typeof body?.error === 'string' && /^[a-z_]{1,64}$/.test(body.error) ? body.error : 'unknown';
        const first = Array.isArray(body?.error_codes) ? body.error_codes[0] : undefined;
        const aadsts = typeof first === 'number' && Number.isInteger(first) ? first : 0;
        throw new MicrosoftRejected(`token_exchange:${name}:${aadsts}`);
      }
      if (typeof body?.id_token !== 'string') throw new MicrosoftRejected('token_missing_id_token');
      return body.id_token;
    },

    async verifyIdToken(idToken, expectedNonce) {
      let payload: Record<string, unknown>;
      try {
        ({ payload } = await jwtVerify(idToken, jwks, {
          algorithms: ['RS256'],
          issuer: MICROSOFT_ISSUER,
          audience: opts.clientId,
          clockTolerance: CLOCK_TOLERANCE_SEC,
          requiredClaims: ['exp', 'iat'],
        }));
      } catch {
        throw new MicrosoftRejected('id_token_invalid');
      }
      if (payload.tid !== BENNETT_TENANT_ID) throw new MicrosoftRejected('tenant');
      if (payload.nonce !== expectedNonce) throw new MicrosoftRejected('nonce');
      if (typeof payload.oid !== 'string' || payload.oid === '') throw new MicrosoftRejected('oid_missing');
      const name = typeof payload.name === 'string' && payload.name.trim() !== '' ? payload.name.trim() : null;
      const username = typeof payload.preferred_username === 'string' ? payload.preferred_username.toLowerCase() : null;
      return { oid: payload.oid, preferredUsername: username, name };
    },
  };
}
