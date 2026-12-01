// FR-15c, FR-15d: blocking and unblocking users.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, retireTestAccounts } from './helpers/staff.js';
import { removeChats } from './helpers/chat.js';

const cleanup = createCleanup();
const users = [];
let alice;
let bob;
let carol;

const newUser = async () => {
  const user = await createAccount({ cleanup });
  users.push(user.id);
  return user;
};

before(async () => {
  await retireTestAccounts();
  alice = await newUser();
  bob = await newUser();
  carol = await newUser();
});

after(async () => {
  try {
    await removeChats(users);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-15c blocks', () => {
  it('needs a login', async () => {
    assert.equal((await api().get('/api/v1/users/me/blocks')).status, 401);
    assert.equal((await api().put(`/api/v1/users/me/blocks/${bob.id}`)).status, 401);
  });

  it('blocks idempotently', async () => {
    const first = await as(alice, 'put', `/users/me/blocks/${bob.id}`);
    assert.equal(first.status, 200);
    assert.equal(first.body.payload.user_id, bob.id);
    const again = await as(alice, 'put', `/users/me/blocks/${bob.id}`);
    assert.equal(again.status, 200);
    assert.equal(again.body.payload.created_at, first.body.payload.created_at);
    const rows = await query('SELECT 1 FROM user_blocks WHERE blocker_id = $1', [alice.id]);
    assert.equal(rows.length, 1);
  });

  it('refuses yourself, an unknown user and a bad id', async () => {
    const self = await as(alice, 'put', `/users/me/blocks/${alice.id}`);
    assert.equal(self.status, 422);
    assert.equal(self.body.errors[0].field, 'user_id');
    const unknown = await as(alice, 'put', `/users/me/blocks/${randomUUID()}`);
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, 'USER_NOT_FOUND');
    assert.equal((await as(alice, 'put', '/users/me/blocks/nope')).status, 422);
  });

  it('lists only the caller\'s own blocks, without contact details', async () => {
    await as(carol, 'put', `/users/me/blocks/${bob.id}`);
    const res = await as(alice, 'get', '/users/me/blocks');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.items.map((item) => item.user_id), [bob.id]);
    assert.equal(res.body.payload.pagination.total, 1);
    assert.equal(JSON.stringify(res.body.payload).includes('@example.test'), false);
    const none = await as(bob, 'get', '/users/me/blocks');
    assert.equal(none.body.payload.pagination.total, 0);
  });

  it('unblocks only the caller\'s own block', async () => {
    // Bob cannot remove the block Alice placed on him.
    const notMine = await as(bob, 'delete', `/users/me/blocks/${alice.id}`);
    assert.equal(notMine.status, 404);
    assert.equal(notMine.body.code, 'BLOCK_NOT_FOUND');

    assert.equal((await as(alice, 'delete', `/users/me/blocks/${bob.id}`)).status, 200);
    assert.equal((await as(alice, 'delete', `/users/me/blocks/${bob.id}`)).status, 404);
    // Carol's block on Bob is untouched.
    const carols = await query('SELECT 1 FROM user_blocks WHERE blocker_id = $1', [carol.id]);
    assert.equal(carols.length, 1);
  });
});
