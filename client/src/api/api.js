const apiBase = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
const responseCache = new Map();
const inFlightRequests = new Map();
let cacheRevision = 0;
const maxCachedResponses = 100;
const requestCacheTags = [
  'events',
  'customerRequests',
  'adminRequests',
  'inventory',
  'packages',
  'adminInventory',
  'adminPackages',
  'adminSummary',
  'notifications',
];

async function request(path, options = {}) {
  const {
    authenticated = true,
    cacheTtlMs = 0,
    cacheTags = [],
    ...fetchOptions
  } = options;
  const method = (fetchOptions.method || 'GET').toUpperCase();
  let token = null;
  if (authenticated) {
    const storedUser = localStorage.getItem('rrc-auth-user');
    if (storedUser) {
      try {
        token = JSON.parse(storedUser).token || null;
      } catch {
        localStorage.removeItem('rrc-auth-user');
      }
    }
  }
  const shouldCache = method === 'GET' && cacheTtlMs > 0;
  const cacheKey = shouldCache
    ? `${token || 'public'}:${apiBase}${path}`
    : null;
  if (shouldCache) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    if (cached) responseCache.delete(cacheKey);
    const inFlight = inFlightRequests.get(cacheKey);
    if (inFlight) return inFlight.promise;
  }

  const headers = new Headers(fetchOptions.headers || {});
  if (fetchOptions.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authenticated && token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const fetchResponse = async () => {
    const response = await fetch(`${apiBase}${path}`, {
      ...fetchOptions,
      headers,
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && body.error === 'Authentication required.' && token) {
        try {
          const currentUser = JSON.parse(localStorage.getItem('rrc-auth-user') || 'null');
          if (currentUser?.token === token) {
            window.dispatchEvent(new Event('rrc:session-expired'));
          }
        } catch {
          localStorage.removeItem('rrc-auth-user');
        }
      }

      const error = new Error(body.error || body.message || response.statusText || 'Request failed');
      error.status = response.status;
      error.code = body.code;
      error.field = body.field;
      error.details = body;
      throw error;
    }

    return body;
  };

  if (!shouldCache) return fetchResponse();

  const revision = cacheRevision;
  const entry = {
    promise: fetchResponse(),
    tags: cacheTags,
  };
  inFlightRequests.set(cacheKey, entry);
  try {
    const value = await entry.promise;
    if (revision === cacheRevision) {
      responseCache.set(cacheKey, {
        value,
        expiresAt: Date.now() + cacheTtlMs,
        tags: cacheTags,
      });
      while (responseCache.size > maxCachedResponses) {
        responseCache.delete(responseCache.keys().next().value);
      }
    }
    return value;
  } finally {
    if (inFlightRequests.get(cacheKey) === entry) {
      inFlightRequests.delete(cacheKey);
    }
  }
}

function invalidateApiCache(tags) {
  cacheRevision += 1;
  const invalidTags = new Set(tags);
  for (const [key, entry] of responseCache) {
    if (entry.tags.some((tag) => invalidTags.has(tag))) responseCache.delete(key);
  }
  for (const [key, entry] of inFlightRequests) {
    if (entry.tags.some((tag) => invalidTags.has(tag))) inFlightRequests.delete(key);
  }
}

function mutate(path, options, tags) {
  return request(path, options).then((response) => {
    invalidateApiCache(tags);
    return response;
  });
}

export function clearApiCache() {
  cacheRevision += 1;
  responseCache.clear();
  inFlightRequests.clear();
}

export function login(username, password, role = 'customer') {
  return request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, role }),
  });
}

export function signup(username, email, contact, password) {
  return request('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ username, email, contact, password }),
  });
}

export function signupInitiate(username, email, contact, password) {
  return request('/auth/signup-initiate', {
    method: 'POST',
    body: JSON.stringify({ username, email, contact, password }),
  });
}

export function signupResend(email) {
  return request('/auth/signup-resend', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function signupVerify(email, code) {
  return request('/auth/signup-verify', {
    method: 'POST',
    body: JSON.stringify({ email, code }),
  });
}

export function loginWithGoogle(token, username = null, contact = null) {
  return request('/auth/google', {
    method: 'POST',
    body: JSON.stringify({ token, username, contact }),
  });
}


export function checkUsernameAvailability(username) {
  return request(`/auth/username-availability?username=${encodeURIComponent(username)}`);
}

export function fetchEvents() {
  return request('/events', {
    authenticated: false,
    cacheTtlMs: 30000,
    cacheTags: ['events'],
  });
}

export function fetchRequests(customerId) {
  return request(customerId ? `/requests?customerId=${encodeURIComponent(customerId)}` : '/requests', {
    cacheTtlMs: 15000,
    cacheTags: ['customerRequests'],
  });
}

export function fetchInventory(
  startDate,
  endDate = startDate,
  excludeRequestCode = '',
  startTime = '',
  endTime = '',
) {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  if (excludeRequestCode) params.set('excludeRequestCode', excludeRequestCode);
  if (startTime && endTime) {
    params.set('startTime', startTime);
    params.set('endTime', endTime);
  }
  const query = params.toString();
  return request(`/requests/inventory${query ? `?${query}` : ''}`, {
    cacheTtlMs: 15000,
    cacheTags: ['inventory'],
  });
}

export function createRequest(payload) {
  return mutate('/requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, requestCacheTags);
}

export function updateRequest(requestCode, payload) {
  return mutate(`/requests/${encodeURIComponent(requestCode)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, requestCacheTags);
}

export function cancelRequest(requestCode) {
  return mutate(`/requests/${encodeURIComponent(requestCode)}/cancel`, {
    method: 'PATCH',
  }, requestCacheTags);
}

export function submitDownpaymentReceipt(requestCode, customerId, image) {
  return mutate(`/requests/${encodeURIComponent(requestCode)}/downpayment-receipt`, {
    method: 'POST',
    body: JSON.stringify({ customerId, image }),
  }, ['customerRequests', 'adminRequests', 'adminSummary', 'notifications']);
}

export function fetchNotifications(customerId) {
  return request(`/requests/notifications?customerId=${encodeURIComponent(customerId)}`, {
    cacheTtlMs: 10000,
    cacheTags: ['notifications'],
  });
}

export function markNotificationRead(id) {
  return mutate(`/requests/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }, ['notifications']);
}

export function markAllNotificationsRead(customerId) {
  return mutate('/requests/notifications/read-all', {
    method: 'PATCH',
    body: JSON.stringify({ customerId }),
  }, ['notifications']);
}


export function fetchPackages(startDate, endDate = startDate, startTime = '', endTime = '') {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  if (startTime && endTime) {
    params.set('startTime', startTime);
    params.set('endTime', endTime);
  }
  const query = params.toString();
  return request(`/packages${query ? `?${query}` : ''}`, {
    cache: 'no-store',
    authenticated: false,
    cacheTtlMs: 30000,
    cacheTags: ['packages'],
  });
}

export function fetchUser(userId) {
  return request(`/user?userId=${encodeURIComponent(userId)}`, {
    cache: 'no-store',
    cacheTtlMs: 60000,
    cacheTags: ['userProfile'],
  });
}

export function touchPresence() {
  return request('/user/presence', { method: 'POST' });
}

export function fetchUserPresenceStatuses(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return Promise.resolve({ statuses: {} });

  const batches = [];
  for (let index = 0; index < ids.length; index += 500) {
    batches.push(ids.slice(index, index + 500));
  }
  return Promise.all(batches.map((batch) => request('/user/presence/statuses', {
    method: 'POST',
    body: JSON.stringify({ userIds: batch }),
  }))).then((responses) => ({
    statuses: Object.assign({}, ...responses.map((response) => response.statuses || {})),
  }));
}

export function updateUserProfile(userId, profile) {
  return mutate('/user/profile', {
    method: 'POST',
    body: JSON.stringify({ userId, ...profile }),
  }, ['userProfile']);
}

export function confirmAdminEmailChangePassword(currentPassword) {
  return request('/user/admin-email-change/confirm-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword }),
  });
}

export function initiateAdminEmailChange(email, currentPassword) {
  return request('/user/admin-email-change/initiate', {
    method: 'POST',
    body: JSON.stringify({ email, currentPassword }),
  });
}

export function verifyAdminEmailChange(code) {
  return request('/user/admin-email-change/verify', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function removeUserAvatar(userId) {
  return updateUserProfile(userId, { removeAvatar: true });
}

export function changeUserPassword(userId, currentPassword, newPassword) {
  return request('/user/password', {
    method: 'POST',
    body: JSON.stringify({ userId, currentPassword: currentPassword || undefined, newPassword }),
  });
}

export function initiateCustomerPasswordChange(currentPassword) {
  return request('/user/password/change/initiate', {
    method: 'POST',
    body: JSON.stringify({ currentPassword }),
  });
}

export function verifyCustomerPasswordChange(code, newPassword) {
  return request('/user/password/change/verify', {
    method: 'POST',
    body: JSON.stringify({ code, newPassword }),
  });
}

export function fetchChatMessages(userId) {
  return request(userId ? `/chat/messages?userId=${encodeURIComponent(userId)}` : '/chat/messages', {
    cacheTtlMs: 5000,
    cacheTags: ['chatMessages'],
  });
}

export function markConversationRead(customerId) {
  return mutate('/admin/inquiries/read', {
    method: 'PATCH',
    body: JSON.stringify({ customerId }),
  }, ['adminInquiries']);
}

export function deleteConversation(customerId) {
  return mutate(`/admin/inquiries/${encodeURIComponent(customerId)}`, {
    method: 'DELETE',
  }, ['adminInquiries', 'chatMessages']);
}

export function postChatMessage(message) {
  return mutate('/chat/messages', {
    method: 'POST',
    body: JSON.stringify(message),
  }, ['chatMessages', 'adminInquiries']);
}

export function editChatMessage(id, payload) {
  return mutate(`/chat/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, ['chatMessages', 'adminInquiries']);
}

export function deleteChatMessage(id) {
  return mutate(`/chat/messages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  }, ['chatMessages', 'adminInquiries']);
}

export function fetchAdminSummary() {
  return request('/admin/summary', {
    cacheTtlMs: 15000,
    cacheTags: ['adminSummary'],
  });
}

export function updateAdminBookingLimit(maxBookingsPerDay) {
  return mutate('/admin/booking-capacity', {
    method: 'PATCH',
    body: JSON.stringify({ maxBookingsPerDay }),
  }, ['events', 'adminSummary']);
}

export function fetchAdminSettings() {
  return request('/admin/settings', {
    cacheTtlMs: 30000,
    cacheTags: ['adminSettings'],
  });
}

export function updateAdminSettings(settings) {
  return mutate('/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(settings),
  }, ['adminSettings']);
}

export function fetchAdminRequests() {
  return request('/admin/requests', {
    cacheTtlMs: 15000,
    cacheTags: ['adminRequests'],
  });
}

export function updateAdminRequest(requestCode, payload) {
  return mutate(`/admin/requests/${encodeURIComponent(requestCode)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, requestCacheTags);
}

export function deleteAdminRequest(requestCode) {
  return mutate(`/admin/requests/${encodeURIComponent(requestCode)}`, {
    method: 'DELETE',
  }, requestCacheTags);
}

export function updateAdminRequestStatus(requestCode, status) {
  return updateAdminRequest(requestCode, { status });
}

export function fetchAdminInquiries() {
  return request('/admin/inquiries', {
    cacheTtlMs: 5000,
    cacheTags: ['adminInquiries'],
  });
}

export function fetchAdminInquiryProfiles(customerIds) {
  const ids = [...new Set(customerIds
    .filter((id) => typeof id === 'string' && id.trim() && id.length <= 40)
    .map((id) => id.trim()))];
  const batches = [];
  for (let index = 0; index < ids.length; index += 500) {
    batches.push(ids.slice(index, index + 500));
  }
  if (batches.length === 0) return Promise.resolve([]);

  return Promise.all(batches.map((customerIds) => request('/admin/inquiries/profiles', {
    method: 'POST',
    body: JSON.stringify({ customerIds }),
  }))).then((responses) => responses.flatMap((response) => response.profiles || []));
}

export function sendAdminInquiryReply(message) {
  return mutate('/admin/inquiries', {
    method: 'POST',
    body: JSON.stringify(message),
  }, ['adminInquiries', 'chatMessages']);
}

export function editAdminInquiryMessage(id, payload) {
  return editChatMessage(id, payload);
}

export function fetchAdminInventory() {
  return request('/admin/inventory', {
    cacheTtlMs: 30000,
    cacheTags: ['adminInventory'],
  });
}

export function updateAdminInventoryItem(itemCode, payload) {
  return mutate(`/admin/inventory/${encodeURIComponent(itemCode)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, ['inventory', 'adminInventory', 'packages', 'adminPackages']);
}

export function createAdminInventoryItem(payload) {
  return mutate('/admin/inventory', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, ['inventory', 'adminInventory', 'packages', 'adminPackages']);
}

export function deleteAdminInventoryItem(itemCode) {
  return mutate(`/admin/inventory/${encodeURIComponent(itemCode)}`, {
    method: 'DELETE',
  }, ['inventory', 'adminInventory', 'packages', 'adminPackages']);
}


export function fetchAdminPackages() {
  return request('/admin/packages', {
    cache: 'no-store',
    cacheTtlMs: 30000,
    cacheTags: ['adminPackages'],
  });
}

export function updateAdminPackage(id, payload) {
  return mutate(`/admin/packages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, ['packages', 'adminPackages']);
}

export function deleteAdminPackage(id) {
  return mutate(`/admin/packages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  }, ['packages', 'adminPackages']);
}

export function verifyGoogleReset(token) {
  return request('/auth/google-verify-reset', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export function resetGooglePassword(token, password) {
  return request('/auth/google-reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  });
}

export function resetInitiate(email) {
  return request('/auth/reset-initiate', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function resetVerify(email, code, password) {
  return request('/auth/reset-verify', {
    method: 'POST',
    body: JSON.stringify({ email, code, password }),
  });
}


export function createAdminPackage(payload) {
  return mutate('/admin/packages', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, ['packages', 'adminPackages']);
}

export function fetchAboutInfo() {
  return request('/about', {
    authenticated: false,
    cacheTtlMs: 300000,
    cacheTags: ['aboutInfo'],
  });
}

export function updateAboutInfo(payload) {
  return mutate('/about', {
    method: 'PUT',
    body: JSON.stringify(payload),
  }, ['aboutInfo']);
}
