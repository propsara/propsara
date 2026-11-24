import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api, errorText } from "../api";
import { useAuth } from "../auth";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import Icon from "../components/Icon";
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
      <button type="button" className="btn alt sm" onClick={() => (user ? setOpen(true) : navigate("/login", { state: { from: loc.pathname + loc.search } }))}><Icon name="bell" size={15} /> Get alerts for this search</button>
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

export default function Search() {
  const [sp, setSp] = useSearchParams();
  const meta = useGet<Meta>("/meta");
  // The first load fits the map to the matching plots. After that the list always follows the map: pan or zoom and it updates.
  const [first, setFirst] = useState(true);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [more, setMore] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  // One screen: map on the left, plots on the right. The footer is hidden so the map gets the full height.
  useEffect(() => { document.body.classList.add("fullmap"); return () => document.body.classList.remove("fullmap"); }, []);
  // Close the filter menu on an outside click or Escape.
  useEffect(() => {
    if (!more) return;
    const down = (e: MouseEvent) => { if (!popRef.current?.contains(e.target as Node)) setMore(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMore(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [more]);

  const params = new URLSearchParams();
  KEYS.forEach((k) => sp.get(k) && params.set(k, sp.get(k)!));
  params.set("limit", "50");
  if (!first && bounds) Object.entries(bounds).forEach(([k, v]) => params.set(k, String(v)));
  const { data, error } = useGet<PlotPage>("/plots?" + params.toString());
  // Runs after the map has fitted itself to the first results; from then on searches use the visible area.
  useEffect(() => { if (data && first) setFirst(false); }, [data, first]);

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    v ? n.set(k, v) : n.delete(k);
    setFirst(true); // a changed filter looks at the whole area again, then fits the map to what it finds
    setSp(n, { replace: true });
  };
  const val = (k: string) => sp.get(k) ?? "";
  const extra = ["minSize", "maxSize", "maxPrice", "sort"].filter((k) => sp.get(k)).length;
  const saveFilters = Object.fromEntries(SAVE_KEYS.filter((k) => sp.get(k)).map((k) => [k, sp.get(k)!]));

  return (
    <div className="mapapp">
      <div className="mapbar">
        <div className="filters compact">
          <div><label htmlFor="b-type">Type</label><select id="b-type" value={val("type")} onChange={(e) => set("type", e.target.value)}>
            <option value="">Any</option><option>Residential</option><option>Commercial</option></select></div>
          <div><label htmlFor="b-vil">Location</label><select id="b-vil" value={val("village")} onChange={(e) => set("village", e.target.value)}>
            <option value="">Any</option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
          <div><label htmlFor="b-face">Facing</label><select id="b-face" value={val("facing")} onChange={(e) => set("facing", e.target.value)}>
            <option value="">Any</option>{FACINGS.map((f) => <option key={f}>{f}</option>)}</select></div>
          <div className="pop" ref={popRef}>
            <button type="button" className="btn alt" aria-expanded={more} aria-haspopup="dialog" onClick={() => setMore(!more)}><Icon name="sliders" size={16} /> Filters{extra ? ` (${extra})` : ""}</button>
            {more && <div className="pop-panel" role="dialog" aria-label="More filters">
              <div><label htmlFor="b-min">Min size (sq.yd)</label><select id="b-min" value={val("minSize")} onChange={(e) => set("minSize", e.target.value)}>
                <option value="">Any</option>{[120, 150, 200, 300, 500, 1000].map((n) => <option key={n}>{n}</option>)}</select></div>
              <div><label htmlFor="b-max">Max size (sq.yd)</label><select id="b-max" value={val("maxSize")} onChange={(e) => set("maxSize", e.target.value)}>
                <option value="">Any</option>{[150, 200, 300, 500, 1000, 2000].map((n) => <option key={n}>{n}</option>)}</select></div>
              <div><label htmlFor="b-price">Max price</label><select id="b-price" value={val("maxPrice")} onChange={(e) => set("maxPrice", e.target.value)}>
                <option value="">Any</option><option value="2500000">Under ₹25L</option><option value="5000000">Under ₹50L</option><option value="10000000">Under ₹1 Cr</option></select></div>
              <div><label htmlFor="b-sort">Sort</label><select id="b-sort" value={val("sort")} onChange={(e) => set("sort", e.target.value)}>
                <option value="">Newest</option><option value="lo">Price: low to high</option><option value="hi">Price: high to low</option></select></div>
              <div className="pop-actions">
                <button type="button" className="btn alt sm" onClick={() => { setFirst(true); setSp({}, { replace: true }); setMore(false); }}>Clear all</button>
                <button type="button" className="btn sm" onClick={() => setMore(false)}>Done</button>
              </div>
            </div>}
          </div>
        </div>
        <div className="mapbar-row">
          <SaveSearch filters={saveFilters} />
          <span className="count">{data ? `${data.total} plot${data.total === 1 ? "" : "s"}${data.total > data.items.length ? ` (showing ${data.items.length})` : ""}` : ""}</span>
        </div>
      </div>
      {!data ? <div className="wrap"><Loading error={error} /></div> : (
        <div className="mapsplit">
          <MapView plots={data.items} fit={first} onMove={setBounds} height="100%" />
          <div className="list">{data.items.length === 0 ? <p className="muted" style={{ padding: 16 }}>No plots match. Try clearing a filter.</p> : data.items.map((p) => <PlotCard key={p.id} plot={p} row />)}</div>
        </div>)}
    </div>
  );
}
