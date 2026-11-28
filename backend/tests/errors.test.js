import { after, before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import createHttpError from 'http-errors';
import { body } from 'express-validator';
import request from 'supertest';
import { validate } from '../src/middlewares/validate.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

// A throwaway app, so the middleware is tested without adding test routes to the real one.
const buildApp = () => {
  const app = express();
  app.use(express.json());

  app.post(
    '/validated',
    body('password').isString().isLength({ min: 8 }).withMessage('Too short'),
    validate,
    (req, res) => res.json({ success: true }),
  );
  app.get('/pg/:code', (req) => {
    throw Object.assign(new Error('secret table detail'), { code: req.params.code });
  });
  app.get('/missing', async () => {
    throw createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });
  });
  app.get('/crash', async () => {
    throw new Error('secret internal detail');
  });

  app.use(errorHandler);
  return app;
};

const app = buildApp();

before(() => mock.method(console, 'error', () => {}));
after(() => mock.restoreAll());

describe('FR-40b: validate', () => {
  it('returns 422 with field errors and never echoes the value', async () => {
    const res = await request(app).post('/validated').send({ password: 'hunter2' });

    assert.equal(res.status, 422);
    assert.equal(res.body.code, 'VALIDATION_FAILED');
    assert.deepEqual(res.body.errors, [{ field: 'password', message: 'Too short' }]);
    assert.ok(!res.text.includes('hunter2'));
  });

  it('lets a valid request through', async () => {
    const res = await request(app).post('/validated').send({ password: 'long enough' });
    assert.equal(res.status, 200);
  });
});

describe('error handler', () => {
  const cases = [
    ['23505', 409],
    ['23503', 409],
    ['23514', 422],
    ['22P02', 422],
    ['42501', 403],
    ['40001', 409],
    ['40P01', 409],
  ];

  for (const [code, status] of cases) {
    it(`maps pg code ${code} to ${status} without leaking detail`, async () => {
      const res = await request(app).get(`/pg/${code}`);

      assert.equal(res.status, status);
      assert.equal(res.body.success, false);
      assert.ok(!res.text.includes('secret'));
    });
  }

  it('keeps the stable code of an application error from an async handler', async () => {
    const res = await request(app).get('/missing');

    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'ORDER_NOT_FOUND');
    assert.equal(res.body.message, 'Order not found');
  });

  it('returns a generic 500 and logs the full error', async () => {
    console.error.mock.resetCalls();
    const res = await request(app).get('/crash');

    assert.equal(res.status, 500);
    assert.equal(res.body.code, 'INTERNAL_ERROR');
    assert.ok(!res.text.includes('secret'));
    assert.equal(console.error.mock.calls[0].arguments[0].message, 'secret internal detail');
  });
});
