import type { Redis } from 'ioredis';

/** One in-progress Microsoft sign-in, keyed by its random `state`. Lives 10 minutes, used once. */
export type SignInFlow = { nonce: string; verifier: string };

export const FLOW_TTL_SEC = 600;

export type FlowStore = ReturnType<typeof createFlowStore>;

export function createFlowStore(redis: Redis) {
  const key = (state: string) => `oauth:${state}`;
  return {
    async save(state: string, flow: SignInFlow): Promise<void> {
      await redis.set(key(state), JSON.stringify(flow), 'EX', FLOW_TTL_SEC);
    },
    /** Reads and deletes in one step, so a state can never be replayed. */
    async take(state: string): Promise<SignInFlow | null> {
      const raw = await redis.getdel(key(state));
      return raw ? (JSON.parse(raw) as SignInFlow) : null;
    },
  };
}
