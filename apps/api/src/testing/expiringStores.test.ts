import { randomUUID } from 'node:crypto';
import { createMemoryExpiringStores } from '../container';
import { expiringStoresContract } from './expiringStoresContract';

expiringStoresContract('memory', async () => {
  let nowMs = Date.UTC(2026, 10, 1, 10);
  return {
    stores: createMemoryExpiringStores(() => new Date(nowMs)),
    advance(ms) {
      nowMs += ms;
    },
    newAccountId: async () => randomUUID(),
  };
});
