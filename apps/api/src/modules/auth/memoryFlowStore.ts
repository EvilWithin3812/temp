import type { Clock } from '../../clock';
import { flowExpiry, type FlowStore, type SignInFlow } from './flowStore';

/** In-memory sign-in flows for unit tests. Same contract as the Postgres one. */
export function createMemoryFlowStore(now: Clock): FlowStore {
  const rows = new Map<string, { flow: SignInFlow; expiresAt: number }>();

  return {
    async save(state, flow) {
      rows.set(state, { flow: { ...flow }, expiresAt: flowExpiry(now()).getTime() });
    },
    async take(state) {
      const row = rows.get(state);
      rows.delete(state);
      return row && row.expiresAt > now().getTime() ? row.flow : null;
    },
  };
}
