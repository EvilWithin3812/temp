import type { Pool } from 'pg';
import type { Clock } from '../../clock';
import { flowExpiry, type FlowStore } from './flowStore';

/** Sign-in flows in `identity.sign_in_flows`, through the identity pool only. */
export function createPgFlowStore(identity: Pool, now: Clock): FlowStore {
  return {
    async save(state, flow) {
      await identity.query(
        'INSERT INTO identity.sign_in_flows (state, nonce, verifier, expires_at) VALUES ($1, $2, $3, $4)',
        [state, flow.nonce, flow.verifier, flowExpiry(now())],
      );
    },
    // One DELETE … RETURNING: of two concurrent callbacks, only one gets the row.
    async take(state) {
      const { rows } = await identity.query<{ nonce: string; verifier: string }>(
        'DELETE FROM identity.sign_in_flows WHERE state = $1 AND expires_at > $2 RETURNING nonce, verifier',
        [state, now()],
      );
      const row = rows[0];
      return row ? { nonce: row.nonce, verifier: row.verifier } : null;
    },
  };
}
