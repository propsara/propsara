import { useCallback, useEffect, useState } from "react";

const TOKEN_KEY = "sp_token";
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (t: string | null) => {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
};

// Empty in dev (Vite proxies /api). Set VITE_API_URL to the API origin in production.
const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

let apcrdaStatus: Promise<boolean> | undefined;
/** Whether APCRDA lookup is switched on. One request is shared by every component that asks. */
export function useApcrdaEnabled(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    apcrdaStatus ??= api<{ enabled: boolean }>("GET", "/apcrda/status").then((s) => s.enabled, () => false);
    let live = true;
    void apcrdaStatus.then((v) => { if (live) setOn(v); });
    return () => { live = false; };
  }, []);
  return on;
}

export const apiUrl = (path: string) => `${BASE}${path}`;
export const photoUrl = (id: number) => `${BASE}/api/photos/${id}`;

export async function uploadPhoto(plotId: number, blob: Blob): Promise<number> {
  const token = getToken();
  const res = await fetch(`${BASE}/api/plots/${plotId}/photos`, {
    method: "POST",
    headers: { "content-type": blob.type, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Upload failed");
  return data.id as number;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public details: string[] = []) { super(message); }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(BASE + "/api" + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Request failed", data.details);
  return data as T;
}

/** GET helper. Pass null to skip. Re-fetches when `path` changes; `reload` forces a refresh. */
export function useGet<T>(path: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: path !== null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path === null) { setState({ loading: false }); return; }
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    api<T>("GET", path).then(
      (data) => live && setState({ data, loading: false }),
      (e: Error) => live && setState({ error: e.message, loading: false }),
    );
    return () => { live = false; };
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export const errorText = (e: unknown) =>
  e instanceof ApiError ? [e.message, ...e.details].join(": ") : e instanceof Error ? e.message : "Something went wrong";
