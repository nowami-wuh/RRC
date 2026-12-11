import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  clearApiCache,
  createRequest,
  deleteChatMessage,
  fetchAdminInquiryProfiles,
  fetchEvents,
  fetchInventory,
  fetchChatMessages,
  fetchAdminInquiries,
  fetchNotifications,
  fetchPackages,
  initiateCustomerPasswordChange,
  markNotificationRead,
  postChatMessage,
  sendAdminInquiryReply,
  verifyCustomerPasswordChange,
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

test('chat messages are reused across navigation and refreshed after sending', async () => {
  mockLocalStorage();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({ messages: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await fetchChatMessages('customer-1');
  await fetchChatMessages('customer-1');
  await postChatMessage({ text: 'Hello' });
  await fetchChatMessages('customer-1');

  assert.equal(fetchCount, 3);
});

test('admin inquiries are reused across navigation and refreshed after a reply', async () => {
  mockLocalStorage();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({ messages: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await fetchAdminInquiries();
  await fetchAdminInquiries();
  await sendAdminInquiryReply({ text: 'Reply' });
  await fetchAdminInquiries();

  assert.equal(fetchCount, 3);
});

test('notification reads are reused and invalidated after marking one read', async () => {
  mockLocalStorage();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({ notifications: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await fetchNotifications('customer-1');
  await fetchNotifications('customer-1');
  await markNotificationRead('notification-1');
  await fetchNotifications('customer-1');

  assert.equal(fetchCount, 3);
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

test('availability requests omit incomplete time ranges and preserve complete ranges', async () => {
  mockLocalStorage();
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return mockJsonResponse();
  };

  await fetchInventory('2026-12-11', '2026-12-12', '', '09:00', '');
  await fetchPackages('2026-12-11', '2026-12-12', '', '17:00');
  await fetchPackages('2026-12-11', '2026-12-12', '09:00', '17:00');

  const incompleteRanges = urls.slice(0, 2).map((url) => new URL(url, 'https://rrc.test').searchParams);
  incompleteRanges.forEach((params) => {
    assert.equal(params.has('startTime'), false);
    assert.equal(params.has('endTime'), false);
  });

  const completeRange = new URL(urls[2], 'https://rrc.test').searchParams;
  assert.equal(completeRange.get('startTime'), '09:00');
  assert.equal(completeRange.get('endTime'), '17:00');
});

test('inquiry profile requests omit invalid customer IDs', async () => {
  mockLocalStorage();
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({ profiles: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await fetchAdminInquiryProfiles([null, '', ' customer-1 ', 'x'.repeat(41)]);

  assert.deepEqual(requestBody, { customerIds: ['customer-1'] });
});

test('customer password changes use separate verification initiation and completion requests', async () => {
  mockLocalStorage();
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await initiateCustomerPasswordChange('current-password');
  await verifyCustomerPasswordChange('123456', 'new-password');

  assert.match(calls[0].url, /\/user\/password\/change\/initiate$/);
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), { currentPassword: 'current-password' });
  assert.match(calls[1].url, /\/user\/password\/change\/verify$/);
  assert.equal(calls[1].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].options.body), { code: '123456', newPassword: 'new-password' });
});

test('chat message deletion sends an authenticated DELETE request', async () => {
  mockLocalStorage();
  localStorage.setItem('rrc-auth-user', JSON.stringify({ token: 'test-token' }));
  let call;
  globalThis.fetch = async (url, options) => {
    call = { url: String(url), options };
    return new Response(JSON.stringify({ message: { id: 12, isDeleted: true } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await deleteChatMessage(12);

  assert.match(call.url, /\/chat\/messages\/12$/);
  assert.equal(call.options.method, 'DELETE');
  assert.equal(call.options.headers.get('Authorization'), 'Bearer test-token');
});
