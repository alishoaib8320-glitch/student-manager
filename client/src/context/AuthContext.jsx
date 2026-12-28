import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as api from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => api.getStoredUser());
  const [status, setStatus] = useState(() => (api.getToken() ? 'checking' : 'ready'));

  // Verify session on mount when a token exists
  useEffect(() => {
    if (!api.getToken()) {
      setStatus('ready');
      return;
    }
    let cancelled = false;
    api
      .me()
      .then((data) => {
        if (cancelled) return;
        if (data && data.user) {
          setUser(data.user);
          localStorage.setItem(api.USER_KEY, JSON.stringify(data.user));
        }
        setStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        // 401 already handled by client (clears storage + redirect); other errors keep stored user
        setStatus('ready');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await api.login(email, password);
    setUser(data.user);
    return data;
  }, []);

  const register = useCallback(async (name, email, password, institute) => {
    const data = await api.register(name, email, password, institute);
    setUser(data.user);
    return data;
  }, []);

  const completeOAuth = useCallback(async (ticket) => {
    const data = await api.exchangeOAuthTicket(ticket);
    setUser(data.user);
    return data;
  }, []);

  // Revoke the session on the server first (no password prompt), then clear
  // local state. Even if the server call fails (expired/revoked/network), the
  // local session is always cleared so the UI lands on the login page.
  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Local cleanup below still applies; an expired or already-revoked
      // token needs no further server action.
    } finally {
      api.clearSession();
      setUser(null);
      setStatus('ready');
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await api.logoutAll();
    } catch {
      // Local cleanup below still applies.
    } finally {
      api.clearSession();
      setUser(null);
      setStatus('ready');
    }
  }, []);

  const updateProfile = useCallback(async (fields) => {
    const data = await api.updateProfile(fields);
    if (data && data.user) {
      setUser(data.user);
      localStorage.setItem(api.USER_KEY, JSON.stringify(data.user));
    }
    return data;
  }, []);

  const updateInstitute = useCallback(async (name) => {
    const data = await api.updateInstitute(name);
    if (data && data.user) {
      setUser(data.user);
      localStorage.setItem(api.USER_KEY, JSON.stringify(data.user));
    }
    return data;
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      isAuthenticated: Boolean(user && api.getToken()),
      login,
      register,
      completeOAuth,
      logout,
      logoutAll,
      updateProfile,
      updateInstitute,
    }),
    [user, status, login, register, completeOAuth, logout, logoutAll, updateProfile, updateInstitute]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
