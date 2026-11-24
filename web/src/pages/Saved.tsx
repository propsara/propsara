import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, errorText, useGet } from "../api";
import { useAuth } from "../auth";
import { Loading } from "../components/bits";
import { inr, type SavedSearch } from "../types";
import { FavoritesList } from "./Favorites";

export function describeQuery(q: SavedSearch["query"]): string {
  const parts = [
    q.type && String(q.type), q.village && String(q.village), q.facing && `${q.facing} facing`,
    q.minSize && `min ${q.minSize} sq.yd`, q.maxSize && `max ${q.maxSize} sq.yd`, q.maxPrice && `under ${inr(Number(q.maxPrice))}`, q.q && `"${q.q}"`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "All plots";
}

function SearchesList() {
  const { data, error, reload } = useGet<SavedSearch[]>("/saved-searches");
  const navigate = useNavigate();
  const [err, setErr] = useState("");

  async function open(s: SavedSearch) {
    try { await api("POST", `/saved-searches/${s.id}/seen`); } catch { /* viewing still works */ }
    navigate("/search?" + new URLSearchParams(Object.entries(s.query).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString());
  }
  async function remove(s: SavedSearch) {
    if (!confirm(`Delete the saved search "${s.name}"?`)) return;
    try { await api("DELETE", `/saved-searches/${s.id}`); reload(); } catch (x) { setErr(errorText(x)); }
  }

  if (!data) return <Loading error={error} />;
  if (data.length === 0) return <p className="muted">No saved searches yet. Set filters on <Link to="/search">Search</Link> and tap "Get alerts for this search".</p>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {err && <div className="alert">{err}</div>}
      {data.map((s) => (
        <div key={s.id} className="panel" style={{ display: "flex", gap: 12, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <b>{s.name}</b> {s.newCount > 0 && <span className="pill approved">{s.newCount} new</span>}
            <div className="muted">{describeQuery(s.query)}</div>
            <div className="muted">Alerts to WhatsApp +{s.phone}</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn sm" onClick={() => open(s)}>View plots</button>
            <button className="btn danger sm" onClick={() => remove(s)}>Delete</button>
          </div>
        </div>))}
    </div>
  );
}

export default function Saved() {
  const [sp, setSp] = useSearchParams();
  const { favs } = useAuth();
  const tab = sp.get("tab") === "searches" ? "searches" : "plots";
  return (
    <section><div className="wrap">
      <h1>Saved</h1>
      <div className="seg" role="tablist" aria-label="Saved items" style={{ marginBottom: 20 }}>
        <button type="button" role="tab" aria-selected={tab === "plots"} className={tab === "plots" ? "on" : ""} onClick={() => setSp({}, { replace: true })}>Plots ({favs.size})</button>
        <button type="button" role="tab" aria-selected={tab === "searches"} className={tab === "searches" ? "on" : ""} onClick={() => setSp({ tab: "searches" }, { replace: true })}>Searches &amp; alerts</button>
      </div>
      {tab === "plots" ? <FavoritesList /> : <SearchesList />}
    </div></section>
  );
}
