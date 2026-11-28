import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, closePool } from './helpers/index.js';

after(() => closePool());

describe('operations endpoints', () => {
  it('GET /health answers without the database', async () => {
    const res = await api().get('/health');

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(res.body.payload, { status: 'ok' });
  });

  it('GET /ready answers when the database does', async () => {
    const res = await api().get('/ready');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload, { status: 'ready' });
  });

  it('answers an unknown path with the standard 404 body', async () => {
    const res = await api().get('/api/v1/nothing-here');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, {
      success: false,
      code: 'ROUTE_NOT_FOUND',
      message: 'Route not found',
      errors: [],
    });
  });

  it('FR-40c: sets security headers and allows no unlisted origin', async () => {
    const res = await api().get('/health').set('Origin', 'https://not-listed.invalid');

    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });

  it('rejects invalid JSON with 400 and an oversized body with 413', async () => {
    const invalid = await api().post('/health').set('Content-Type', 'application/json').send('{bad');
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, 'INVALID_JSON');

    const large = await api().post('/health').send({ text: 'a'.repeat(200_000) });
    assert.equal(large.status, 413);
    assert.equal(large.body.code, 'PAYLOAD_TOO_LARGE');
  });
});
