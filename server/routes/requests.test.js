import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import requestRoutes from './requests.js';

for (const type of ['book', 'rent']) {
  test(`${type} requests reject an end date before the start date`, async (t) => {
    const app = express();
    app.use(express.json());
    app.use('/api/requests', requestRoutes);

    const server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    }));

    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type,
        customerId: 'RRC-TEST',
        ...(type === 'book' ? { serviceAgreementAccepted: true, pax: '10' } : {}),
        date: '2099-12-31',
        endDate: '2099-12-30',
        timeStart: '09:00',
        timeEnd: '17:00',
      }),
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'The event end date must be on or after the start date.',
    });
  });
}

test('request edits require an authenticated customer', async (t) => {
  const app = express();
  app.use(express.json());
  app.use('/api/requests', requestRoutes);

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));

  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/requests/RQ-TEST`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: { title: 'Updated event' } }),
  });

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    error: 'Only customers may edit their own pending requests.',
  });
});
