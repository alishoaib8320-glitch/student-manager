// API client for the Student Manager backend.
// Handles token auth, JSON parsing, 401 handling and error normalization.

export const TOKEN_KEY = 'sm_token';
export const USER_KEY = 'sm_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

/** Normalize an error payload into { status, message, errors, code }. */
function toError(status, payload, fallbackMessage) {
  const body = payload && typeof payload === 'object' ? payload : {};
  const message =
    typeof body.message === 'string' && body.message
      ? body.message
      : fallbackMessage || 'Something went wrong. Please try again.';
  const errors = Array.isArray(body.errors) ? body.errors : undefined;
  const code = typeof body.code === 'string' ? body.code : undefined;
  return { status, message, errors, code };
}

/**
 * Core request wrapper.
 * @param {string} path
 * @param {{method?: string, body?: any, auth?: boolean, query?: Record<string, any>, raw?: boolean}} options
 * @returns {Promise<any>}
 * @throws {{status: number, message: string, errors?: Array, code?: string}}
 */
export async function request(path, options = {}) {
  const { method = 'GET', body, auth = true, query, raw = false } = options;

  let url = path;
  if (query) {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        params.append(key, String(value));
      }
    });
    const qs = params.toString();
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }

  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw toError(0, {}, 'Network error. Check your connection and try again.');
  }

  // Blob response (CSV export)
  if (raw) {
    if (!res.ok) {
      let payload = null;
      try {
        payload = await res.json();
      } catch {
        /* ignore */
      }
      throw toError(res.status, payload, `Request failed (${res.status}).`);
    }
    return res.blob();
  }

  // No content
  if (res.status === 204) return null;

  let payload = null;
  const text = await res.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  // 401 handling — clear session and redirect to login with reason
  if (res.status === 401) {
    const currentPath = window.location.pathname + window.location.search;
    const onAuthPage = currentPath.startsWith('/login');
    if (!onAuthPage) {
      const code = payload && typeof payload.code === 'string' ? payload.code : undefined;
      const reason =
        code === 'TOKEN_EXPIRED' || code === 'TOKEN_INVALID' || code === 'AUTH_REQUIRED'
          ? 'expired'
          : 'expired';
      clearSession();
      window.location.assign(`/login?reason=${reason}`);
    }
    throw toError(401, payload, 'Your session has expired. Please sign in again.');
  }

  if (!res.ok) {
    throw toError(res.status, payload, `Request failed (${res.status}).`);
  }

  return payload;
}

function withMessage(promise, fallback) {
  return promise.catch((err) => {
    if (err && typeof err.message === 'string' && err.message) return Promise.reject(err);
    return Promise.reject({ ...err, message: err.message || fallback });
  });
}

// ---------- Auth ----------

export async function login(email, password) {
  const data = await request('/auth/login', { method: 'POST', body: { email, password }, auth: false });
  if (data && data.token && data.user) setSession(data.token, data.user);
  return data;
}

export async function register(name, email, password) {
  const data = await request('/auth/register', {
    method: 'POST',
    body: { name, email, password },
    auth: false,
  });
  if (data && data.token && data.user) setSession(data.token, data.user);
  return data;
}

export async function me() {
  return withMessage(request('/auth/me'), 'Unable to verify your session.');
}

export async function updateProfile(fields) {
  return withMessage(
    request('/auth/profile', { method: 'PATCH', body: fields }),
    'Could not update your profile.'
  );
}

export async function changePassword(currentPassword, newPassword) {
  return withMessage(
    request('/auth/password', { method: 'PATCH', body: { currentPassword, newPassword } }),
    'Could not change your password.'
  );
}

export async function listUsers() {
  return withMessage(request('/users'), 'Could not load users.');
}

// ---------- Students ----------

export function listStudents(params = {}) {
  return withMessage(request('/students', { query: params }), 'Could not load students.');
}

export function getStudent(id) {
  return withMessage(request(`/students/${encodeURIComponent(id)}`), 'Could not load student.');
}

export function createStudent(fields) {
  return withMessage(
    request('/students', { method: 'POST', body: fields }),
    'Could not create student.'
  );
}

export function updateStudent(id, fields) {
  return withMessage(
    request(`/students/${encodeURIComponent(id)}`, { method: 'PUT', body: fields }),
    'Could not update student.'
  );
}

export function deleteStudent(id) {
  return withMessage(
    request(`/students/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    'Could not delete student.'
  );
}

export function listGrades() {
  return withMessage(request('/students/grades'), 'Could not load grades.');
}

export function exportStudentsCsv(params = {}) {
  return withMessage(
    request('/students/export', { query: params, raw: true }),
    'Could not export students.'
  );
}

// ---------- Stats / Activity ----------

export function getDashboard() {
  return withMessage(request('/stats/dashboard'), 'Could not load dashboard.');
}

export function listActivity(params = {}) {
  return withMessage(request('/activity', { query: params }), 'Could not load activity.');
}
