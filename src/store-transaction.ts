import type { Pool, PoolClient } from 'pg';

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      discardClient = true;
      throw new AggregateError([error, rollbackError], 'Store transaction rollback failed', {
        cause: rollbackError,
      });
    }
    throw error;
  } finally {
    client.release(discardClient);
  }
}
