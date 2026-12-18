import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api';
import type { Me } from '../lib/types';

interface RegisterInput {
  name: string;
  email: string;
  password: string;
  nativeLanguage: string;
  subtitleLanguage: string;
}

interface AuthValue {
  user: Me | null;
  loading: boolean;
  login(email: string, password: string): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>;
  update(patch: Partial<Pick<Me, 'name' | 'bio' | 'nativeLanguage' | 'subtitleLanguage' | 'autoDetect' | 'showOriginal' | 'voiceTranslation' | 'voiceGender' | 'signMode' | 'signLanguage'>>): Promise<void>;
  setUser(u: Me): void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<{ user: Me }>('/api/auth/me')
      .then((r) => setUser(r.user))
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) console.warn(e);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api.post<{ user: Me }>('/api/auth/login', { email, password });
    setUser(r.user);
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const r = await api.post<{ user: Me }>('/api/auth/register', input);
    setUser(r.user);
  }, []);

  const logout = useCallback(async () => {
    await api.post('/api/auth/logout').catch(() => {});
    setUser(null);
  }, []);

  const update = useCallback<AuthValue['update']>(async (patch) => {
    const r = await api.patch<{ user: Me }>('/api/users/me', patch);
    setUser(r.user);
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout, update, setUser }), [user, loading, login, register, logout, update]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
