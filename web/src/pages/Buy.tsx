import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useGet } from "../api";
import { Loading, Pager, PlotGrid } from "../components/bits";
import MapView, { type Bounds } from "../components/MapView";
import PlotCard from "../components/PlotCard";
import { FACINGS, type Meta, type PlotPage } from "../types";

const KEYS = ["type", "village", "facing", "minSize", "maxSize", "maxPrice", "q", "sort"] as const;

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
