import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, getToken, setToken } from "./api";
import type { User } from "./types";

interface Ctx {
  user: User | null;
  ready: boolean;
  favs: Set<number>;
  login(email: string, password: string): Promise<void>;
  register(name: string, email: string, password: string, phone: string): Promise<{ emailSent: boolean }>;
  refresh(): Promise<void>;
  setUser(u: User): void;
  logout(): void;
  toggleFav(id: number): Promise<void>;
}
const AuthCtx = createContext<Ctx>(null!);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [favs, setFavs] = useState<Set<number>>(new Set());

  const loadFavs = useCallback(async () => setFavs(new Set(await api<number[]>("GET", "/favorites/ids").catch(() => []))), []);

  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    api<User>("GET", "/auth/me")
      .then((u) => { setUser(u); return loadFavs(); })
      .catch(() => setToken(null))
      .finally(() => setReady(true));
  }, [loadFavs]);

  const finish = async (r: { token: string; user: User }) => { setToken(r.token); setUser(r.user); await loadFavs(); };

  const value = useMemo<Ctx>(() => ({
    user, ready, favs,
    login: async (email, password) => finish(await api("POST", "/auth/login", { email, password })),
    register: async (name, email, password, phone) => {
      const r = await api<{ token: string; user: User; emailSent: boolean }>("POST", "/auth/register", { name, email, password, phone });
      await finish(r);
      return { emailSent: r.emailSent };
    },
    refresh: async () => { setUser(await api<User>("GET", "/auth/me")); },
    setUser,
    logout: () => { setToken(null); setUser(null); setFavs(new Set()); },
    toggleFav: async (id) => {
      const has = favs.has(id);
      await api(has ? "DELETE" : "PUT", `/favorites/${id}`);
      setFavs((s) => { const n = new Set(s); has ? n.delete(id) : n.add(id); return n; });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [user, ready, favs]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
