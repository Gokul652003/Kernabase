import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { clearToken, getToken, SESSION_ENDED, setToken } from '../lib/auth';
import type { AuthUser } from '../types';

export function useAuthState() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (!getToken()) {
        setLoading(false);
        return;
      }
      try {
        const me = await api.me();
        if (!cancelled) setUser(me);
      } catch {
        if (!cancelled) {
          clearToken();
          setUser(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    check();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cancelled from another device: dropping the user sends protected pages to the login form.
  useEffect(() => {
    const onEnded = () => setUser(null);
    window.addEventListener(SESSION_ENDED, onEnded);
    return () => window.removeEventListener(SESSION_ENDED, onEnded);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    setToken(res.token);
    setUser(res.user);
  }, []);

  const signup = useCallback(async (email: string, password: string) => {
    const res = await api.signup(email, password);
    setToken(res.token);
    setUser(res.user);
  }, []);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
  }, []);

  const changePassword = useCallback(async (current: string, next: string) => {
    const res = await api.changePassword(current, next);
    setToken(res.token);
  }, []);

  const logoutEverywhere = useCallback(async () => {
    await api.logoutEverywhere();
    clearToken();
    setUser(null);
  }, []);

  return { user, loading, login, signup, logout, changePassword, logoutEverywhere };
}
