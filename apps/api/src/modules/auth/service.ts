import { createHash, randomBytes } from 'node:crypto';
import { UNIVERSITY_DOMAIN, type AuthSession, type ConfirmDetailsInput, type Me, type SignInError } from '@circle/shared';
import type { Config } from '../../config';
import { AppError } from '../../http/errors';
import type { Logger } from '../../log';
import { EnrollmentTaken, type Account, type AccountsService } from '../accounts/service';
import type { FlowStore } from './flowStore';
import { MicrosoftRejected, type MicrosoftClient } from './microsoft';
import type { SessionStore } from './sessions';

/** What Microsoft sends back to the callback (already shape-checked by the route). */
export type CallbackQuery = { state?: string; code?: string; error?: string };

/**
 * `flowConsumed` is false only when the callback's state didn't match the browser's flow cookie:
 * then the request may not be this browser's, so the sign-in in progress is left alone.
 */
export type SignInResult =
  | { ok: true; token: string; redirectTo: string; flowConsumed: true }
  | { ok: false; reason: SignInError; redirectTo: string; flowConsumed: boolean };

const STATE_MISMATCH = 'state_mismatch';

/** A sign-in that ends without a session. `detail` is a fixed code for logs; never identity. */
class Rejection extends Error {
  constructor(readonly reason: SignInError, readonly detail: string) {
    super(detail);
  }
}

export type AuthService = ReturnType<typeof createAuthService>;

export function createAuthService(deps: {
  config: Pick<Config, 'API_ORIGIN' | 'WEB_ORIGIN'>;
  microsoft: MicrosoftClient;
  flows: FlowStore;
  sessions: SessionStore;
  accounts: AccountsService;
  log: Logger;
}) {
  const { config, microsoft, flows, sessions, accounts, log } = deps;
  const redirectUri = `${config.API_ORIGIN}/auth/microsoft/callback`;
  const random = () => randomBytes(32).toString('base64url');

  async function signIn(cookieState: string | undefined, query: CallbackQuery) {
    // Nothing in the query is acted on, errors included, until its state matches this browser's flow.
    if (!query.state || !cookieState || cookieState !== query.state) throw new Rejection('failed', STATE_MISMATCH);
    const flow = await flows.take(query.state);
    if (query.error) {
      throw query.error === 'access_denied'
        ? new Rejection('cancelled', 'access_denied')
        : new Rejection('failed', 'microsoft_error');
    }
    if (!flow) throw new Rejection('failed', 'flow_missing');
    if (!query.code) throw new Rejection('failed', 'code_missing');

    let claims;
    try {
      const idToken = await microsoft.redeemCode({ code: query.code, codeVerifier: flow.verifier, redirectUri });
      claims = await microsoft.verifyIdToken(idToken, flow.nonce);
    } catch (err) {
      if (err instanceof MicrosoftRejected) throw new Rejection('failed', err.detail);
      throw err;
    }
    if (!claims.preferredUsername?.endsWith(UNIVERSITY_DOMAIN)) throw new Rejection('not_bennett', 'domain');

    let account;
    try {
      account = await accounts.findOrCreate({ oid: claims.oid, email: claims.preferredUsername, name: claims.name });
    } catch (err) {
      if (err instanceof EnrollmentTaken) throw new Rejection('failed', 'enrollment_taken');
      throw err;
    }
    const gate = accounts.signInGate(account);
    if (gate === 'suspended') throw new Rejection('suspended', 'suspended');
    if (gate === 'deactivated') throw new Rejection('failed', 'deactivated');

    const token = await sessions.create(account.id);
    return { token, redirectTo: account.status === 'active' ? `${config.WEB_ORIGIN}/` : `${config.WEB_ORIGIN}/sign-in` };
  }

  const signInToContinue = () => new AppError('unauthorized', 'Sign in to continue.');

  /** The account id behind a live session, whatever the account's status. */
  async function requireSession(token: string | undefined): Promise<string> {
    const accountId = token ? await sessions.resolve(token) : null;
    if (!accountId) throw signInToContinue();
    return accountId;
  }

  return {
    /** Begins a Microsoft sign-in. `state` goes in a cookie to bind the flow to this browser. */
    async startSignIn(): Promise<{ state: string; url: string }> {
      const state = random();
      const nonce = random();
      const verifier = random();
      const codeChallenge = createHash('sha256').update(verifier).digest('base64url');
      await flows.save(state, { nonce, verifier });
      return { state, url: microsoft.authorizeUrl({ state, nonce, codeChallenge, redirectUri }) };
    },

    /** Handles Microsoft's redirect. Never throws: every outcome is a redirect to the web app. */
    async completeSignIn(cookieState: string | undefined, query: CallbackQuery): Promise<SignInResult> {
      try {
        const { token, redirectTo } = await signIn(cookieState, query);
        log.info({ outcome: 'signed_in' }, 'sign-in');
        return { ok: true, token, redirectTo, flowConsumed: true };
      } catch (err) {
        // Reason codes only. Error messages can carry identity (e.g. DB constraint details).
        if (err instanceof Rejection) {
          log.info({ outcome: 'rejected', reason: err.reason, detail: err.detail }, 'sign-in');
        } else {
          log.error({ outcome: 'rejected', reason: 'failed', detail: 'internal', errType: (err as Error)?.name }, 'sign-in');
        }
        const rejection = err instanceof Rejection ? err : new Rejection('failed', 'internal');
        return {
          ok: false,
          reason: rejection.reason,
          redirectTo: `${config.WEB_ORIGIN}/sign-in?error=${rejection.reason}`,
          flowConsumed: rejection.detail !== STATE_MISMATCH,
        };
      }
    },

    async getSession(token: string | undefined): Promise<AuthSession> {
      const accountId = token ? await sessions.resolve(token) : null;
      if (!accountId) return { status: 'signed_out' };
      const account = await accounts.getById(accountId);
      if (account?.status === 'unverified') return { status: 'pending', details: accounts.toPendingDetails(account) };
      if (account?.status === 'active') return { status: 'active', me: accounts.toMe(account) };
      // Suspended, deactivated or gone: no session survives.
      await sessions.destroyAll(accountId);
      return { status: 'signed_out' };
    },

    /**
     * The gate for every signed-in route except confirm and sign-out: a live session on an
     * `active` account, else 401. A suspended, deactivated or missing account also loses every
     * session. A pending account keeps its session so it can still confirm.
     */
    async requireActiveAccount(token: string | undefined): Promise<Account> {
      const accountId = await requireSession(token);
      const account = await accounts.getById(accountId);
      if (account?.status === 'active') return account;
      if (account?.status !== 'unverified') await sessions.destroyAll(accountId);
      throw signInToContinue();
    },

    async confirm(token: string | undefined, input: ConfirmDetailsInput): Promise<Me> {
      const accountId = await requireSession(token);
      return accounts.confirmDetails(accountId, input);
    },

    async signOut(token: string | undefined): Promise<void> {
      if (token) await sessions.destroy(token);
    },

    async signOutAll(token: string | undefined): Promise<void> {
      const accountId = await requireSession(token);
      await sessions.destroyAll(accountId);
    },
  };
}
