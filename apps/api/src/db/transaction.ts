import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

/**
 * Runs several repository calls as one all-or-nothing unit, even across modules (e.g. a feed
 * post and its poll). Services see only this; repositories built on the same `Db` join it.
 */
export interface UnitOfWork {
  run<T>(work: () => Promise<T>): Promise<T>;
}

/** In-memory repositories have nothing to roll back: the work just runs. */
export const memoryUnitOfWork: UnitOfWork = { run: (work) => work() };

export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<R>>;
}

/** A pool for pg repositories that join the surrounding unit of work, if there is one. */
export interface Db extends Queryable, UnitOfWork {
  /** BEGIN … COMMIT on one connection (ROLLBACK on a throw); joins the surrounding transaction. */
  transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T>;
}

export function createDb(pool: Pool): Db {
  // The connection of the transaction this async call chain runs in.
  const current = new AsyncLocalStorage<PoolClient>();

  async function transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
    const joined = current.getStore();
    if (joined) return work(joined);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await current.run(client, () => work(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return {
    query: (text, values) => (current.getStore() ?? pool).query(text, values),
    transaction,
    run: (work) => transaction(() => work()),
  };
}
