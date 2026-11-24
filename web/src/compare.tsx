import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

export const MAX_COMPARE = 4;
const KEY = "sp_compare";

interface Ctx { ids: number[]; has(id: number): boolean; toggle(id: number): void; remove(id: number): void; clear(): void; full: boolean }
const CompareCtx = createContext<Ctx>(null!);
export const useCompare = () => useContext(CompareCtx);

const load = (): number[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => Number.isInteger(x)).slice(0, MAX_COMPARE) : [];
  } catch { return []; }
};

/** Plots picked for comparison. Kept in the browser, so it needs no account. */
export function CompareProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<number[]>(load);
  const save = useCallback((next: number[]) => {
    setIds(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  }, []);
  const value = useMemo<Ctx>(() => ({
    ids,
    full: ids.length >= MAX_COMPARE,
    has: (id) => ids.includes(id),
    toggle: (id) => save(ids.includes(id) ? ids.filter((x) => x !== id) : ids.length >= MAX_COMPARE ? ids : [...ids, id]),
    remove: (id) => save(ids.filter((x) => x !== id)),
    clear: () => save([]),
  }), [ids, save]);
  return <CompareCtx.Provider value={value}>{children}</CompareCtx.Provider>;
}

/** Appears at the bottom of the screen once at least one plot is picked. */
export function CompareTray() {
  const { ids, clear, full } = useCompare();
  const loc = useLocation();
  if (ids.length === 0 || loc.pathname === "/compare") return null;
  return (
    <div className="tray" role="region" aria-label="Plots to compare">
      <span><b>{ids.length}</b> plot{ids.length === 1 ? "" : "s"} selected{full ? " (maximum)" : ""}</span>
      <Link className="btn sm" to={`/compare?ids=${ids.join(",")}`}>Compare{ids.length < 2 ? " (pick one more)" : ""}</Link>
      <button className="btn alt sm" onClick={clear}>Clear</button>
    </div>
  );
}
