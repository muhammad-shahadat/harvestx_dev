import pg from 'pg';
import { env } from './env.js';

// `date` columns stay YYYY-MM-DD strings; a JS Date would shift the day across time zones.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

// '[::1]' is how a URL's hostname spells it; '::1' is how a `host` parameter does.
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

const buildConnectionConfig = (databaseUrl) => {
  const url = new URL(databaseUrl);
  const wantsChannelBinding = url.searchParams.get('channel_binding') === 'require';

  // pg lets sslmode in the URL override the `ssl` option, so remove it and decide here:
  // certificates are always verified for a remote host.
  url.searchParams.delete('sslmode');
  url.searchParams.delete('channel_binding');

  // pg connects to a `host` query parameter instead of the URL's host when there is one.
  const host = url.searchParams.get('host') || url.hostname;

  return {
    connectionString: url.toString(),
    ssl: LOCAL_HOSTS.includes(host) ? false : { rejectUnauthorized: true },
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

// Work that must only happen once the change is visible to everyone, such as a socket emit.
const commitCallbacks = new WeakMap();

// Runs `callback` after this transaction commits; it never runs if the transaction rolls back.
export const onCommit = (client, callback) => {
  const callbacks = commitCallbacks.get(client);
  if (!callbacks) {
    throw new Error('onCommit needs a client from withTx');
  }
  callbacks.push(callback);
};

// The change is already committed, so a failing callback is logged and never fails the request.
const runCommitCallbacks = async (callbacks) => {
  for (const callback of callbacks) {
    try {
      await callback();
    } catch (error) {
      console.error('After-commit callback failed:', error);
    }
  }
};

export const withTx = async (work) => {
  const client = await pool.connect();
  // The pool's idle listener is detached while a client is checked out.
  client.on('error', logClientError);
  let brokenError;
  const callbacks = [];
  commitCallbacks.set(client, callbacks);

  try {
    await client.query('BEGIN');
    const result = await work(client);
    const commit = await client.query('COMMIT');
    // PostgreSQL answers COMMIT with ROLLBACK, not an error, when an earlier statement failed
    // and the callback swallowed it. Reporting success then would lose the writes silently.
    if (commit.command === 'ROLLBACK') {
      throw new Error('Transaction was rolled back because a statement in it failed');
    }
    commitCallbacks.delete(client);
    await runCommitCallbacks(callbacks);
    return result;
  } catch (error) {
    commitCallbacks.delete(client);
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
