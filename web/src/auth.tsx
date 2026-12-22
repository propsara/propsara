import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, getToken, setToken } from "./api";
import type { AccountType, User } from "./types";

interface Ctx {
  user: User | null;
  ready: boolean;
  login(login: string, password: string): Promise<void>;
  register(name: string, email: string, password: string, phone: string, accountType: AccountType): Promise<{ emailSent: boolean }>;
  refresh(): Promise<void>;
  setUser(u: User): void;
  logout(): void;
}
const AuthCtx = createContext<Ctx>(null!);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    // Forget the sign-in only when the server says it is no longer valid (expired, or the account was deleted). A
    // failed check (no connection, too many requests, a server error) keeps it, and the next page load tries again.
    api<User>("GET", "/auth/me")
      .then(setUser)
      .catch((e) => { if (e instanceof ApiError && e.status === 401) setToken(null); })
      .finally(() => setReady(true));
  }, []);

  const finish = async (r: { token: string; user: User }) => { setToken(r.token); setUser(r.user); };

  const value = useMemo<Ctx>(() => ({
    user, ready,
    login: async (login, password) => finish(await api("POST", "/auth/login", { login, password })),
    register: async (name, email, password, phone, accountType) => {
      const r = await api<{ token: string; user: User; emailSent: boolean }>("POST", "/auth/register", { name, email, password, phone, accountType });
      await finish(r);
      return { emailSent: r.emailSent };
    },
    refresh: async () => { setUser(await api<User>("GET", "/auth/me")); },
    setUser,
    logout: () => { setToken(null); setUser(null); },
  }), [user, ready]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
