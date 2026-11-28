import pg from 'pg';
import { env } from './env.js';

// `date` columns stay YYYY-MM-DD strings; a JS Date would shift the day across time zones.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

const buildConnectionConfig = (databaseUrl) => {
  const url = new URL(databaseUrl);
  const wantsChannelBinding = url.searchParams.get('channel_binding') === 'require';

  // pg lets sslmode in the URL override the `ssl` option, so remove it and decide here:
  // certificates are always verified for a remote host.
  url.searchParams.delete('sslmode');
  url.searchParams.delete('channel_binding');

  return {
    connectionString: url.toString(),
    ssl: LOCAL_HOSTS.includes(url.hostname) ? false : { rejectUnauthorized: true },
    enableChannelBinding: wantsChannelBinding,
  };
};

const pool = new pg.Pool({
  ...buildConnectionConfig(env.databaseUrl),
  max: 10,
  idleTimeoutMillis: 30_000,
  // Generous because a suspended Neon database takes a few seconds to wake.
  connectionTimeoutMillis: 15_000,
});

// Without this, an idle connection dropped by the server would crash the process.
pool.on('error', (error) => {
  console.error('Idle database client error:', error);
});

const logClientError = (error) => {
  console.error('Database client error during a transaction:', error);
};

export const withTx = async (work) => {
  const client = await pool.connect();
  // The pool's idle listener is detached while a client is checked out.
  client.on('error', logClientError);
  let brokenError;

  try {
    await client.query('BEGIN');
    const result = await work(client);
    const commit = await client.query('COMMIT');
    // PostgreSQL answers COMMIT with ROLLBACK, not an error, when an earlier statement failed
    // and the callback swallowed it. Reporting success then would lose the writes silently.
    if (commit.command === 'ROLLBACK') {
      throw new Error('Transaction was rolled back because a statement in it failed');
    }
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('ROLLBACK failed:', rollbackError);
      brokenError = rollbackError;
    }
    throw error;
  } finally {
    client.off('error', logClientError);
    // Passing an error destroys the connection instead of returning it to the pool.
    client.release(brokenError);
  }
};

export const getPoolStats = () => ({
  total: pool.totalCount,
  idle: pool.idleCount,
  waiting: pool.waitingCount,
});

export const closePool = () => pool.end();
