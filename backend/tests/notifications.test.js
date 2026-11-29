import { api, closePool, createCleanup, withTx } from './helpers/index.js';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { as, createLoggedInUser } from './helpers/data.js';
import { insertNotification } from '../src/models/notificationModel.js';

const cleanup = createCleanup();

// Notifications reference the user, so they are tracked after it and deleted first.
const createUserWithNotifications = async (count) => {
  const user = await createLoggedInUser(cleanup);
  cleanup.track('notifications', 'user_id', user.id);
  await withTx(async (client) => {
    for (let index = 0; index < count; index += 1) {
      await insertNotification(client, {
        userId: user.id,
        type: 'test_notice',
        params: { index },
        entityType: 'user',
        entityId: user.id,
      });
    }
  });
  return user;
};

const list = async (user, query = '') =>
  (await as(user, 'get', `/notifications${query}`)).body.payload;
const unread = async (user) =>
  (await as(user, 'get', '/notifications/unread-count')).body.payload.unread_count;

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

describe('FR-37b notifications', () => {
  it('needs a login', async () => {
    for (const [method, path] of [
      ['get', ''],
      ['get', '/unread-count'],
      ['post', '/1/read'],
      ['post', '/read-all'],
    ]) {
      assert.equal((await api()[method](`/api/v1/notifications${path}`)).status, 401, path);
    }
  });

  it('lists own rows newest first with a cursor', async () => {
    const user = await createUserWithNotifications(3);
    await createUserWithNotifications(1);

    const first = await list(user, '?limit=2');
    assert.deepEqual(
      first.items.map((item) => item.params.index),
      [2, 1],
    );
    assert.equal(first.next_cursor, first.items[1].id);
    assert.equal(first.items[0].type, 'test_notice');
    assert.equal(first.items[0].entity_type, 'user');
    assert.equal(first.items[0].entity_id, user.id);

    const rest = await list(user, `?limit=2&cursor=${first.next_cursor}`);
    assert.deepEqual(
      rest.items.map((item) => item.params.index),
      [0],
    );
    assert.equal(rest.next_cursor, null);
  });

  it('validates the cursor, limit and id', async () => {
    const user = await createUserWithNotifications(0);
    for (const query of ['?cursor=abc', '?cursor=0', `?cursor=${'9'.repeat(19)}`, '?limit=0']) {
      assert.equal((await as(user, 'get', `/notifications${query}`)).status, 422, query);
    }
    assert.equal((await as(user, 'post', '/notifications/abc/read')).status, 422);
  });

  it('marks one as read, keeping the first time', async () => {
    const user = await createUserWithNotifications(2);
    assert.equal(await unread(user), 2);
    const { id } = (await list(user)).items[0];

    const read = await as(user, 'post', `/notifications/${id}/read`);
    assert.equal(read.status, 200);
    assert.ok(read.body.payload.read_at);
    const again = await as(user, 'post', `/notifications/${id}/read`);
    assert.equal(again.body.payload.read_at, read.body.payload.read_at);
    assert.equal(await unread(user), 1);
  });

  it("FR-40g answers 404 for another user's notification", async () => {
    const owner = await createUserWithNotifications(1);
    const other = await createUserWithNotifications(0);
    const { id } = (await list(owner)).items[0];

    const res = await as(other, 'post', `/notifications/${id}/read`);
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'NOTIFICATION_NOT_FOUND');
    assert.equal(await unread(owner), 1);
    assert.deepEqual((await list(other)).items, []);
  });

  it("marks only the caller's rows with read-all", async () => {
    const user = await createUserWithNotifications(2);
    const other = await createUserWithNotifications(1);

    const res = await as(user, 'post', '/notifications/read-all');
    assert.equal(res.body.payload.updated, 2);
    assert.equal(await unread(user), 0);
    assert.equal(await unread(other), 1);
  });
});
