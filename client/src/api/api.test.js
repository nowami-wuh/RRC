import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  clearApiCache,
  createRequest,
  fetchEvents,
} from './api.js';

const originalFetch = globalThis.fetch;
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

afterEach(() => {
  clearApiCache();
  globalThis.fetch = originalFetch;
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  } else {
    delete globalThis.localStorage;
  }
});

function mockLocalStorage() {
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  });
}

function mockJsonResponse() {
  return new Response(JSON.stringify({ eventsByDate: {} }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('GET requests are deduplicated and reused across navigation', async () => {
  mockLocalStorage();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return mockJsonResponse();
  };

  await Promise.all([fetchEvents(), fetchEvents()]);
  await fetchEvents();

  assert.equal(fetchCount, 1);
});

test('request mutations invalidate cached calendar data', async () => {
  mockLocalStorage();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return mockJsonResponse();
  };

  await fetchEvents();
  await createRequest({ event: { title: 'Test booking' } });
  await fetchEvents();

  assert.equal(fetchCount, 3);
});
