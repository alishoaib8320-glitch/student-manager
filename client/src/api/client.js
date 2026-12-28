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
  const { method = 'GET', body, auth = true, query, raw = false, signal } = options;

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
      signal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err; // caller cancelled on purpose
    throw toError(0, {}, 'Network error. Check your connection and try again.');
  }

  // Parse the body once so both JSON and blob paths can inspect it.
  const isBlob = res.status !== 204 && (raw || (res.headers.get('content-type') || '').includes('text/csv'));

  let payload = null;
  let blob = null;

  if (isBlob) {
    if (res.ok) {
      blob = await res.blob();
    } else {
      try {
        payload = await res.json();
      } catch {
        /* ignore */
      }
    }
  } else if (res.status !== 204) {
    const text = await res.text();
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
  }

  // 401 handling — only genuine session failures (missing/expired/invalid
  // token, deleted account) clear the session and redirect to login. Domain
  // 401s such as OTP_INVALID/OTP_LOCKED (wrong email verification code) or
  // OAUTH_TICKET_INVALID are thrown to the caller so the page can show its
  // own message without signing the user out.
  const SESSION_ERROR_CODES = new Set(['AUTH_REQUIRED', 'TOKEN_EXPIRED', 'TOKEN_INVALID', 'TOKEN_REVOKED', 'ACCOUNT_DISABLED', 'USER_NOT_FOUND']);
  if (res.status === 401) {
    const currentPath = window.location.pathname + window.location.search;
    const onAuthPage = currentPath.startsWith('/login');
    const code = payload && typeof payload.code === 'string' ? payload.code : undefined;
    const isSessionError = !code || SESSION_ERROR_CODES.has(code);
    if (!onAuthPage && isSessionError) {
      clearSession();
      window.location.assign('/login?reason=expired');
    }
    throw toError(401, payload, 'Your session has expired. Please sign in again.');
  }

  // 403 handling — the backend rejected this caller for the resource (e.g.
  // an administrator was demoted mid-session). Send the user to the
  // access-denied page instead of a generic error; the backend response
  // itself never included the protected data.
  if (res.status === 403) {
    const currentPath = window.location.pathname;
    const code = payload && typeof payload.code === 'string' ? payload.code : undefined;
    if (code === 'FORBIDDEN' && !currentPath.startsWith('/access-denied') && !currentPath.startsWith('/login')) {
      window.location.assign('/access-denied');
    }
    throw toError(res.status, payload, `Request failed (${res.status}).`);
  }

  if (!res.ok) {
    throw toError(res.status, payload, `Request failed (${res.status}).`);
  }

  if (res.status === 204) return null;
  if (raw) return blob;

  return payload;
}

function withMessage(promise, fallback) {
  return promise.catch((err) => {
    if (err && err.name === 'AbortError') return Promise.reject(err); // keep cancellation intact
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

export async function register(name, email, password, institute = {}) {
  const data = await request('/auth/register', {
    method: 'POST',
    body: {
      name,
      email,
      password,
      instituteMode: institute.instituteMode || undefined,
      instituteName: institute.instituteName || undefined,
      inviteCode: institute.inviteCode || undefined,
    },
    auth: false,
  });
  if (data && data.token && data.user) setSession(data.token, data.user);
  return data;
}

export function getOAuthProviders() {
  return request('/auth/oauth/providers', { auth: false });
}

export async function exchangeOAuthTicket(ticket) {
  const data = await request('/auth/oauth/exchange', {
    method: 'POST',
    body: { ticket },
    auth: false,
  });
  if (data && data.token && data.user) setSession(data.token, data.user);
  return data;
}

export async function me() {
  return withMessage(request('/auth/me'), 'Unable to verify your session.');
}

export async function logout() {
  return withMessage(
    request('/auth/logout', { method: 'POST', body: {} }),
    'Could not log out.'
  );
}

export async function logoutAll() {
  return withMessage(
    request('/auth/logout-all', { method: 'POST', body: {} }),
    'Could not log out from all sessions.'
  );
}

export async function updateProfile(fields) {
  return withMessage(
    request('/auth/profile', { method: 'PATCH', body: fields }),
    'Could not update your profile.'
  );
}

export async function updateInstitute(name) {
  return withMessage(
    request('/auth/institute', { method: 'PATCH', body: { name } }),
    'Could not update your institute.'
  );
}

// Password flows use emailed one-time codes: no old password is ever typed.
// `requestPasswordOtp`/`forgotPassword` may return a `devOtp` when the server
// has no SMTP credentials configured outside production (dev/test only).
export async function requestPasswordOtp() {
  return withMessage(
    request('/auth/password/otp', { method: 'POST', body: {} }),
    'Could not send the verification code.'
  );
}

export async function verifyPasswordOtp(code, newPassword) {
  return withMessage(
    request('/auth/password/verify', { method: 'POST', body: { code, newPassword } }),
    'Could not update your password.'
  );
}

export async function forgotPassword(email) {
  return withMessage(
    request('/auth/password/forgot', { method: 'POST', body: { email }, auth: false }),
    'Could not send the verification code.'
  );
}

export async function resetPassword(email, code, newPassword) {
  return withMessage(
    request('/auth/password/reset', { method: 'POST', body: { email, code, newPassword }, auth: false }),
    'Could not reset your password.'
  );
}

export async function listUsers() {
  return withMessage(request('/auth/users'), 'Could not load users.');
}

// ---------- Students ----------

export function listStudents(params = {}, { signal } = {}) {
  return withMessage(request('/students', { query: params, signal }), 'Could not load students.');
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
