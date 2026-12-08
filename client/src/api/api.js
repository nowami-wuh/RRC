const apiBase = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

async function request(path, options = {}) {
  const { authenticated = true, ...fetchOptions } = options;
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
  const headers = new Headers(fetchOptions.headers || {});
  if (fetchOptions.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authenticated && token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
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
  return request('/events', { authenticated: false });
}

export function fetchRequests(customerId) {
  return request(customerId ? `/requests?customerId=${encodeURIComponent(customerId)}` : '/requests');
}

export function fetchInventory(startDate, endDate = startDate, excludeRequestCode = '') {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  if (excludeRequestCode) params.set('excludeRequestCode', excludeRequestCode);
  const query = params.toString();
  return request(`/requests/inventory${query ? `?${query}` : ''}`);
}

export function createRequest(payload) {
  return request('/requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateRequest(requestCode, payload) {
  return request(`/requests/${encodeURIComponent(requestCode)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function cancelRequest(requestCode) {
  return request(`/requests/${encodeURIComponent(requestCode)}/cancel`, {
    method: 'PATCH',
  });
}

export function submitDownpaymentReceipt(requestCode, customerId, image) {
  return request(`/requests/${encodeURIComponent(requestCode)}/downpayment-receipt`, {
    method: 'POST',
    body: JSON.stringify({ customerId, image }),
  });
}

export function fetchNotifications(customerId) {
  return request(`/requests/notifications?customerId=${encodeURIComponent(customerId)}`);
}

export function markNotificationRead(id) {
  return request(`/requests/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
}

export function markAllNotificationsRead(customerId) {
  return request('/requests/notifications/read-all', {
    method: 'PATCH',
    body: JSON.stringify({ customerId }),
  });
}


export function fetchPackages(startDate, endDate = startDate) {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const query = params.toString();
  return request(`/packages${query ? `?${query}` : ''}`, { cache: 'no-store', authenticated: false });
}

export function fetchUser(userId) {
  return request(`/user?userId=${encodeURIComponent(userId)}`, { cache: 'no-store' });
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
  return request('/user/profile', {
    method: 'POST',
    body: JSON.stringify({ userId, ...profile }),
  });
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

export function fetchChatMessages(userId) {
  return request(userId ? `/chat/messages?userId=${encodeURIComponent(userId)}` : '/chat/messages');
}

export function markConversationRead(customerId) {
  return request('/admin/inquiries/read', {
    method: 'PATCH',
    body: JSON.stringify({ customerId }),
  });
}

export function deleteConversation(customerId) {
  return request(`/admin/inquiries/${encodeURIComponent(customerId)}`, {
    method: 'DELETE',
  });
}

export function postChatMessage(message) {
  return request('/chat/messages', {
    method: 'POST',
    body: JSON.stringify(message),
  });
}

export function editChatMessage(id, payload) {
  return request(`/chat/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminSummary() {
  return request('/admin/summary');
}

export function updateAdminBookingLimit(maxBookingsPerDay) {
  return request('/admin/booking-capacity', {
    method: 'PATCH',
    body: JSON.stringify({ maxBookingsPerDay }),
  });
}

export function fetchAdminRequests() {
  return request('/admin/requests');
}

export function updateAdminRequest(requestCode, payload) {
  return request(`/admin/requests/${encodeURIComponent(requestCode)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteAdminRequest(requestCode) {
  return request(`/admin/requests/${encodeURIComponent(requestCode)}`, {
    method: 'DELETE',
  });
}

export function updateAdminRequestStatus(requestCode, status) {
  return updateAdminRequest(requestCode, { status });
}

export function fetchAdminInquiries() {
  return request('/admin/inquiries');
}

export function fetchAdminInquiryProfiles(customerIds) {
  const ids = [...new Set(customerIds)];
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
  return request('/admin/inquiries', {
    method: 'POST',
    body: JSON.stringify(message),
  });
}

export function editAdminInquiryMessage(id, payload) {
  return editChatMessage(id, payload);
}

export function fetchAdminInventory() {
  return request('/admin/inventory');
}

export function updateAdminInventoryItem(itemCode, payload) {
  return request(`/admin/inventory/${encodeURIComponent(itemCode)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function createAdminInventoryItem(payload) {
  return request('/admin/inventory', {
    method: 'POST',
  });
}

export function deleteAdminInventoryItem(itemCode) {
  return request(`/admin/inventory/${encodeURIComponent(itemCode)}`, {
    method: 'DELETE',
  });
}


export function fetchAdminPackages() {
  return request('/admin/packages', { cache: 'no-store' });
}

export function updateAdminPackage(id, payload) {
  return request(`/admin/packages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteAdminPackage(id) {
  return request(`/admin/packages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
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
  return request('/admin/packages', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAboutInfo() {
  return request('/about', { authenticated: false });
}

export function updateAboutInfo(payload) {
  return request('/about', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
