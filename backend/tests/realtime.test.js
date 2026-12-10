// API_PLAN §14, FR-13d, FR-37a, FR-2b: socket.io delivers chat messages and notifications with the
// same authentication as HTTP.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { io as connectClient } from 'socket.io-client';
import { closePool, createCleanup } from './helpers/index.js';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { as, createUpazila, GAZIPUR } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  createFarmer,
  createListing,
  listingBody,
  makeLive,
  removeListings,
  seedIds,
} from './helpers/listings.js';
import { createBuyer, removeChats, sendText, startChat } from './helpers/chat.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { attachRealtime, closeRealtime } from '../src/services/realtimeService.js';

const cleanup = createCleanup();
const users = [];
const sockets = [];
const QUIET_MS = 300;
let server;
let url;
let farmer;
let buyer;
let outsider;
let listing;

const track = (user) => {
  users.push(user.id);
  return user;
};

const open = (token, { origin = 'http://app.test' } = {}) => {
  const socket = connectClient(url, {
    auth: token === undefined ? {} : { token },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    extraHeaders: { origin },
  });
  sockets.push(socket);
  return socket;
};

const connected = (socket) =>
  new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });

const refused = (socket) =>
  new Promise((resolve, reject) => {
    socket.once('connect', () => reject(new Error('The connection was accepted')));
    socket.once('connect_error', resolve);
  });

const nextEvent = (socket, event, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No ${event} event`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

// Collects events for a while, to show that one did not arrive.
const eventsDuring = async (socket, event, action) => {
  const seen = [];
  const listener = (payload) => seen.push(payload);
  socket.on(event, listener);
  await action();
  await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  socket.off(event, listener);
  return seen;
};

before(async () => {
  await retireTestAccounts();
  const ids = await seedIds();
  const upazila = await createUpazila(cleanup, GAZIPUR);
  farmer = track(await createFarmer(upazila, { cleanup }));
  buyer = track(await createBuyer(cleanup, upazila));
  outsider = track(await createBuyer(cleanup, upazila));
  listing = await createListing(farmer, listingBody(ids, upazila));
  await makeLive(listing.id);

  server = createServer(app);
  attachRealtime(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    sockets.forEach((socket) => socket.disconnect());
    closeRealtime();
    await new Promise((resolve) => server.close(resolve));
    await removeChats(users);
    await removeListings([farmer.id]);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('§14 socket authentication', () => {
  it('refuses a connection without a valid token', async () => {
    const expired = jwt.sign({}, env.jwtAccessSecret, {
      algorithm: 'HS256',
      subject: buyer.id,
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      expiresIn: -10,
    });
    const otherAudience = jwt.sign({}, env.jwtAccessSecret, {
      algorithm: 'HS256',
      subject: buyer.id,
      issuer: env.jwtIssuer,
      audience: 'someone-else',
      expiresIn: 60,
    });
    for (const token of [undefined, '', 'not-a-token', expired, otherAudience]) {
      const error = await refused(open(token));
      assert.equal(error.message, 'UNAUTHENTICATED');
      assert.deepEqual(error.data, { code: 'UNAUTHENTICATED' });
    }
  });

  it('refuses an account that may not log in', async () => {
    const banned = await createAccount({ cleanup, status: 'banned' });
    const error = await refused(open(banned.token));
    assert.equal(error.message, 'UNAUTHENTICATED');
  });

  it('refuses a page from another origin', async () => {
    // WebSockets skip CORS, so the server checks Origin before the upgrade.
    const error = await refused(open(buyer.token, { origin: 'http://evil.test' }));
    assert.ok(error);
  });

  it('accepts a valid token', async () => {
    const socket = await connected(open(buyer.token));
    assert.equal(socket.connected, true);
  });
});

describe('FR-13d message.created', () => {
  it('reaches both participants and nobody else', async () => {
    const chat = await startChat(buyer, { listing_id: listing.id });
    const buyerSocket = await connected(open(buyer.token));
    const farmerSocket = await connected(open(farmer.token));
    const outsiderSocket = await connected(open(outsider.token));

    const toBuyer = nextEvent(buyerSocket, 'message.created');
    const toFarmer = nextEvent(farmerSocket, 'message.created');
    let sent;
    const leaked = await eventsDuring(outsiderSocket, 'message.created', async () => {
      sent = await sendText(buyer, chat.id, 'ring ০১৭১২৩৪৫৬৭৮');
      assert.equal(sent.status, 201);
    });

    for (const payload of [await toBuyer, await toFarmer]) {
      assert.equal(payload.id, sent.body.payload.id);
      assert.equal(payload.conversation_id, chat.id);
      // Only the masked text is ever delivered (FR-14d).
      assert.equal(payload.body, 'ring [hidden]');
      assert.equal(payload.was_masked, true);
    }
    assert.deepEqual(leaked, []);
  });

  it('sends nothing for a refused message', async () => {
    const chat = await startChat(buyer, { listing_id: listing.id });
    const farmerSocket = await connected(open(farmer.token));
    const seen = await eventsDuring(farmerSocket, 'message.created', async () => {
      const res = await sendText(buyer, chat.id, '');
      assert.equal(res.status, 422);
    });
    assert.deepEqual(seen, []);
  });
});

describe('FR-37a notification.created', () => {
  it('reaches the notified user only', async () => {
    const chat = await startChat(buyer, { listing_id: listing.id });
    await as(farmer, 'post', `/conversations/${chat.id}/read`);
    const farmerSocket = await connected(open(farmer.token));
    const buyerSocket = await connected(open(buyer.token));

    const toFarmer = nextEvent(farmerSocket, 'notification.created');
    const toBuyer = await eventsDuring(buyerSocket, 'notification.created', async () => {
      assert.equal((await sendText(buyer, chat.id, 'are you there?')).status, 201);
    });
    const notification = await toFarmer;
    assert.equal(notification.type, 'message.received');
    assert.equal(notification.entity_type, 'conversation');
    assert.equal(notification.entity_id, chat.id);
    assert.equal(notification.read_at, null);
    assert.equal(notification.user_id, undefined);
    assert.deepEqual(toBuyer, []);
  });
});

describe('FR-36e a ban closes open sockets', () => {
  it('disconnects the banned user after telling them', async () => {
    const admin = await createAdmin(['user_management']);
    const target = await createAccount({ role: 'buyer' });
    const socket = await connected(open(target.token));
    const notice = nextEvent(socket, 'notification.created');
    const disconnected = nextEvent(socket, 'disconnect');

    const res = await as(admin, 'post', `/admin/users/${target.id}/ban`).send({
      reason: 'test_ban',
    });
    assert.equal(res.status, 200);
    assert.equal((await notice).type, 'account.banned');
    assert.equal(await disconnected, 'io server disconnect');
  });
});
