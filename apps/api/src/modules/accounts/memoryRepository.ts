import { randomUUID } from 'node:crypto';
import type { AccountsRepository } from './repository';
import type { AccountRecord, NewAccount } from './types';

export function createMemoryAccountsRepository(): AccountsRepository {
  const rows = new Map<string, AccountRecord>();
  let seq = 0;
  const order = new Map<string, number>();
  const copy = (r: AccountRecord): AccountRecord => ({ ...r });

  return {
    async findById(id) {
      const r = rows.get(id);
      return r ? copy(r) : null;
    },
    async findByIds(ids) {
      return ids.flatMap((id) => {
        const r = rows.get(id);
        return r ? [copy(r)] : [];
      });
    },
    async findByEnrollment(enrollment) {
      for (const r of rows.values()) if (r.enrollment === enrollment) return copy(r);
      return null;
    },
    async listAll() {
      return [...rows.values()].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)).map(copy);
    },
    async upsertByEnrollment(account: NewAccount) {
      for (const r of rows.values()) {
        if (r.enrollment === account.enrollment) {
          Object.assign(r, account);
          return copy(r);
        }
      }
      const row: AccountRecord = { ...account, id: randomUUID(), createdAt: new Date() };
      rows.set(row.id, row);
      order.set(row.id, seq++);
      return copy(row);
    },
  };
}
