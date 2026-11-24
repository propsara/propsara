import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api, errorText } from "../api";
import { useAuth } from "../auth";
import { useGet } from "../api";
import { Loading, Pager, PlotGrid } from "../components/bits";
import MapView, { type Bounds } from "../components/MapView";
import PlotCard from "../components/PlotCard";
import { FACINGS, type Meta, type PlotPage } from "../types";
import { describeQuery } from "./Saved";

const SAVE_KEYS = ["type", "village", "facing", "minSize", "maxSize", "maxPrice", "q"] as const;
const KEYS = ["type", "village", "facing", "minSize", "maxSize", "maxPrice", "q", "sort"] as const;

function SaveSearch({ filters }: { filters: Record<string, string> }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(() => { try { return localStorage.getItem("sp_phone") ?? ""; } catch { return ""; } });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const defaultName = describeQuery(filters).slice(0, 80);

  if (!open) {
    return <>
      {msg?.ok && <div className="alert ok" role="status" style={{ marginBottom: 8 }}>{msg.text} <Link to="/saved?tab=searches">Manage alerts</Link></div>}
      <button type="button" className="btn alt sm" onClick={() => (user ? setOpen(true) : navigate("/login", { state: { from: loc.pathname + loc.search } }))}>🔔 Get alerts for this search</button>
    </>;
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true); setMsg(null);
    try {
      await api("POST", "/saved-searches", { name: String(fd.get("name")), phone, query: filters });
      try { localStorage.setItem("sp_phone", phone); } catch { /* optional */ }
      setMsg({ ok: true, text: "Saved. We will message you on WhatsApp when a matching plot is listed." }); setOpen(false);
    } catch (x) { setMsg({ ok: false, text: errorText(x) }); }
    setBusy(false);
  }
  return (
    <form className="panel" onSubmit={save} style={{ marginTop: 12, display: "grid", gap: 10 }}>
      <div className="filters">
        <div><label htmlFor="ss-name">Name</label><input id="ss-name" name="name" required minLength={2} maxLength={80} defaultValue={defaultName} /></div>
        <div><label htmlFor="ss-phone">WhatsApp number</label><input id="ss-phone" required inputMode="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
      </div>
      {msg && !msg.ok && <div className="alert" role="alert">{msg.text}</div>}
      <div style={{ display: "flex", gap: 8 }}><button className="btn sm" disabled={busy}>{busy ? "Saving…" : "Save search"}</button>
        <button type="button" className="btn alt sm" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

export default function Buy() {
  const [sp, setSp] = useSearchParams();
  const meta = useGet<Meta>("/meta");
  const view = sp.get("view") === "map" ? "map" : "list";
  const [follow, setFollow] = useState(false);
  const [bounds, setBounds] = useState<Bounds | null>(null);

  const params = new URLSearchParams();
  KEYS.forEach((k) => sp.get(k) && params.set(k, sp.get(k)!));
  if (view === "list") {
    params.set("limit", "12");
    if (sp.get("page")) params.set("page", sp.get("page")!);
  } else {
    params.set("limit", "50");
    if (follow && bounds) Object.entries(bounds).forEach(([k, v]) => params.set(k, String(v)));
  }
  const { data, error } = useGet<PlotPage>("/plots?" + params.toString());

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    v ? n.set(k, v) : n.delete(k);
    if (k !== "page") n.delete("page");
    setSp(n, { replace: k !== "view" });
  };
  const val = (k: string) => sp.get(k) ?? "";

  return (
    <section><div className="wrap">
      <div className="meta">
        <h1>Plots for sale</h1>
        <div className="seg" role="tablist" aria-label="View" style={{ margin: 0 }}>
          <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "on" : ""} onClick={() => set("view", "")}>List</button>
          <button type="button" role="tab" aria-selected={view === "map"} className={view === "map" ? "on" : ""} onClick={() => set("view", "map")}>Map</button>
        </div>
      </div>

      <div className="panel filters" style={{ marginBottom: 20 }}>
        <div><label htmlFor="b-q">Search</label><input id="b-q" value={val("q")} placeholder="Title, village, landmark" onChange={(e) => set("q", e.target.value)} /></div>
        <div><label htmlFor="b-type">Type</label><select id="b-type" value={val("type")} onChange={(e) => set("type", e.target.value)}>
          <option value="">Any</option><option>Residential</option><option>Commercial</option></select></div>
        <div><label htmlFor="b-vil">Location</label><select id="b-vil" value={val("village")} onChange={(e) => set("village", e.target.value)}>
          <option value="">Any</option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
        <div><label htmlFor="b-face">Facing</label><select id="b-face" value={val("facing")} onChange={(e) => set("facing", e.target.value)}>
          <option value="">Any</option>{FACINGS.map((f) => <option key={f}>{f}</option>)}</select></div>
        <div><label htmlFor="b-min">Min size (sq.yd)</label><select id="b-min" value={val("minSize")} onChange={(e) => set("minSize", e.target.value)}>
          <option value="">Any</option>{[120, 150, 200, 300, 500, 1000].map((n) => <option key={n}>{n}</option>)}</select></div>
        <div><label htmlFor="b-max">Max size (sq.yd)</label><select id="b-max" value={val("maxSize")} onChange={(e) => set("maxSize", e.target.value)}>
          <option value="">Any</option>{[150, 200, 300, 500, 1000, 2000].map((n) => <option key={n}>{n}</option>)}</select></div>
        <div><label htmlFor="b-price">Max price</label><select id="b-price" value={val("maxPrice")} onChange={(e) => set("maxPrice", e.target.value)}>
          <option value="">Any</option><option value="2500000">Under ₹25L</option><option value="5000000">Under ₹50L</option><option value="10000000">Under ₹1 Cr</option></select></div>
        <div><label htmlFor="b-sort">Sort</label><select id="b-sort" value={val("sort")} onChange={(e) => set("sort", e.target.value)}>
          <option value="">Newest</option><option value="lo">Price: low to high</option><option value="hi">Price: high to low</option></select></div>
        <button className="btn alt" onClick={() => setSp(view === "map" ? { view: "map" } : {})}>Clear</button>
      </div>

      <div style={{ marginBottom: 16 }}>
        <SaveSearch filters={Object.fromEntries(SAVE_KEYS.filter((k) => sp.get(k)).map((k) => [k, sp.get(k)!]))} />
      </div>

      {!data ? <Loading error={error} /> : view === "list" ? (<>
        <div className="meta"><span>{data.total} plot{data.total === 1 ? "" : "s"}</span></div>
        <PlotGrid data={data} />
        <Pager page={data.page} total={data.total} limit={data.limit} onPage={(p) => set("page", String(p))} />
      </>) : (<>
        <div className="meta">
          <label style={{ display: "flex", gap: 6, alignItems: "center", margin: 0, textTransform: "none", letterSpacing: 0, fontSize: ".9rem" }}>
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Search as I move the map</label>
          <span>{data.total} plot{data.total === 1 ? "" : "s"}{data.total > data.items.length ? ` (showing ${data.items.length})` : ""}</span>
        </div>
        <div className="split">
          <div className="list">{data.items.map((p) => <PlotCard key={p.id} plot={p} />)}</div>
          <MapView plots={data.items} fit={!follow} onMove={setBounds} height={640} />
        </div>
      </>)}
    </div></section>
  );
}
