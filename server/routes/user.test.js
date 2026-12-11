import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import userRoutes from './user.js';

async function startUserTestServer(user, t) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = user;
    next();
  });
  app.use('/api/user', userRoutes);

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  return `http://127.0.0.1:${server.address().port}/api/user`;
}

test('customers cannot bypass email verification through the legacy password endpoint', async (t) => {
  const baseUrl = await startUserTestServer({ id: 'RRC-TEST', role: 'customer' }, t);
  const response = await fetch(`${baseUrl}/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    error: 'Customer password changes require email verification.',
  });
});

test('admins cannot use customer password verification endpoints', async (t) => {
  const baseUrl = await startUserTestServer({ id: 'ADMIN-1', role: 'admin' }, t);
  const initiateResponse = await fetch(`${baseUrl}/password/change/initiate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const verifyResponse = await fetch(`${baseUrl}/password/change/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  assert.equal(initiateResponse.status, 403);
  assert.equal(verifyResponse.status, 403);
});
