import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
// The helpers come first: they set the test environment before src is loaded.
import { closePool, createCleanup, testName, withTx } from './helpers/index.js';
import { getPoolStats, onCommit } from '../src/config/db.js';

const cleanup = createCleanup();

const insertCrop = (client, name) =>
  client.query('INSERT INTO crops (name_bn, name_en) VALUES ($1, $2)', [name, name]);

const countCrops = (name) =>
  withTx(async (client) => {
    const { rows } = await client.query(
      'SELECT count(*)::int AS total FROM crops WHERE name_en = $1',
      [name],
    );
    return rows[0].total;
  });

const newCropName = (label) => {
  const name = testName(label);
  cleanup.track('crops', 'name_en', name);
  return name;
};

const assertAllReleased = () => {
  const { total, idle, waiting } = getPoolStats();
  assert.equal(idle, total, 'every client is back in the pool');
  assert.equal(waiting, 0);
};

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

describe('withTx', () => {
  it('commits, returns the callback result and releases the client', async () => {
    const name = newCropName('commit');

    const result = await withTx(async (client) => {
      await insertCrop(client, name);
      return 'done';
    });

    assert.equal(result, 'done');
    assert.equal(await countCrops(name), 1);
    assertAllReleased();
  });

  it('rolls back when the callback throws, and rethrows the same error', async () => {
    const name = newCropName('rollback');
    const failure = new Error('stop here');

    await assert.rejects(
      withTx(async (client) => {
        await insertCrop(client, name);
        throw failure;
      }),
      (error) => error === failure,
    );

    assert.equal(await countCrops(name), 0);
    assertAllReleased();
  });

  it('rolls back earlier writes when a later query fails', async () => {
    const name = newCropName('duplicate');

    await assert.rejects(
      withTx(async (client) => {
        await insertCrop(client, name);
        await insertCrop(client, name);
      }),
      { code: '23505' },
    );

    assert.equal(await countCrops(name), 0);
    assertAllReleased();
  });

  it('does not report success when the callback swallows a failed query', async () => {
    const name = newCropName('swallowed');

    await assert.rejects(
      withTx(async (client) => {
        await insertCrop(client, name);
        await client.query('SELECT 1/0').catch(() => {});
      }),
      /rolled back/,
    );

    assert.equal(await countCrops(name), 0);
    assertAllReleased();
  });

  // The pool holds 10; leaked clients would make a later call time out.
  it('releases the client after more failures than the pool can hold', async () => {
    for (let attempt = 0; attempt < 15; attempt += 1) {
      await assert.rejects(
        withTx(async () => {
          throw new Error('fail');
        }),
        /fail/,
      );
    }

    assertAllReleased();
  });

  it('returns date columns as YYYY-MM-DD strings', async () => {
    const { rows } = await withTx((client) => client.query("SELECT DATE '2026-03-01' AS day"));
    assert.equal(rows[0].day, '2026-03-01');
  });
});

// API_PLAN §14: socket events go out only for changes that were committed.
describe('onCommit', () => {
  it('runs callbacks after COMMIT, in order, when the change is visible', async () => {
    const name = newCropName('on_commit');
    const calls = [];

    await withTx(async (client) => {
      await insertCrop(client, name);
      onCommit(client, async () => calls.push(['first', await countCrops(name)]));
      onCommit(client, () => calls.push(['second']));
      // Nothing runs before the transaction ends.
      assert.deepEqual(calls, []);
    });

    assert.deepEqual(calls, [['first', 1], ['second']]);
    assertAllReleased();
  });

  it('drops callbacks when the transaction rolls back', async () => {
    const calls = [];
    await assert.rejects(
      withTx(async (client) => {
        onCommit(client, () => calls.push('ran'));
        throw new Error('stop here');
      }),
      /stop here/,
    );
    assert.deepEqual(calls, []);
    assertAllReleased();
  });

  it('does not fail a committed request when a callback throws', async (t) => {
    const name = newCropName('on_commit_throws');
    const logged = t.mock.method(console, 'error', () => {});
    const calls = [];

    const result = await withTx(async (client) => {
      await insertCrop(client, name);
      onCommit(client, () => {
        throw new Error('socket down');
      });
      onCommit(client, () => calls.push('still ran'));
      return 'done';
    });

    assert.equal(result, 'done');
    assert.deepEqual(calls, ['still ran']);
    assert.equal(logged.mock.callCount(), 1);
    assert.equal(await countCrops(name), 1);
  });

  it('refuses a client that did not come from withTx', () => {
    assert.throws(() => onCommit({}, () => {}), /withTx/);
  });
});
