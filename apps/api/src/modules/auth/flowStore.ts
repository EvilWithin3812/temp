/** One in-progress Microsoft sign-in, keyed by its random `state`. Lives 10 minutes, used once. */
export type SignInFlow = { nonce: string; verifier: string };

export const FLOW_TTL_SEC = 600;

/**
 * Implemented on Postgres (`identity.sign_in_flows`, role circle_identity) and in memory (unit tests).
 */
export interface FlowStore {
  save(state: string, flow: SignInFlow): Promise<void>;
  /** Reads and deletes in one step, so a state can never be replayed. Null if unknown or expired. */
  take(state: string): Promise<SignInFlow | null>;
}

/** When a flow saved at `now` ends. */
export function flowExpiry(now: Date): Date {
  return new Date(now.getTime() + FLOW_TTL_SEC * 1000);
}
