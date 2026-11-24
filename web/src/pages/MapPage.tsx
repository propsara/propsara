import { useMemo, useState } from "react";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import MapView, { type Bounds } from "../components/MapView";
import PlotCard from "../components/PlotCard";
import { FACINGS, type Meta, type PlotPage } from "../types";

const EMPTY = { village: "", type: "", facing: "", minSize: "", maxSize: "", maxPrice: "" };

export default function MapPage() {
  const meta = useGet<Meta>("/meta");
  const [f, setF] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [follow, setFollow] = useState(false);
  const [bounds, setBounds] = useState<Bounds | null>(null);

  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: "50" });
    Object.entries(applied).forEach(([k, v]) => v && p.set(k, v));
    if (follow && bounds) Object.entries(bounds).forEach(([k, v]) => p.set(k, String(v)));
    return "/plots?" + p.toString();
  }, [applied, follow, bounds]);
  const { data, error } = useGet<PlotPage>(path);
  const set = (k: keyof typeof EMPTY, v: string) => setF({ ...f, [k]: v });

  return (
    <section><div className="wrap">
      <h1>Plot map</h1>
      <form className="panel filters" style={{ marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); setApplied(f); }}>
        <div><label htmlFor="m-vil">Location</label><select id="m-vil" value={f.village} onChange={(e) => set("village", e.target.value)}>
          <option value="">Any</option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
        <div><label htmlFor="m-type">Type</label><select id="m-type" value={f.type} onChange={(e) => set("type", e.target.value)}>
          <option value="">Any</option><option>Residential</option><option>Commercial</option></select></div>
        <div><label htmlFor="m-face">Facing</label><select id="m-face" value={f.facing} onChange={(e) => set("facing", e.target.value)}>
          <option value="">Any</option>{FACINGS.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div><label htmlFor="m-min">Min size</label><select id="m-min" value={f.minSize} onChange={(e) => set("minSize", e.target.value)}>
          <option value="">Any</option>{[120, 150, 200, 300, 500, 1000].map((n) => <option key={n}>{n}</option>)}</select></div>
        <div><label htmlFor="m-max">Max size</label><select id="m-max" value={f.maxSize} onChange={(e) => set("maxSize", e.target.value)}>
          <option value="">Any</option>{[150, 200, 300, 500, 1000, 2000].map((n) => <option key={n}>{n}</option>)}</select></div>
        <div><label htmlFor="m-price">Max budget</label><select id="m-price" value={f.maxPrice} onChange={(e) => set("maxPrice", e.target.value)}>
          <option value="">Any</option><option value="2500000">₹25L</option><option value="5000000">₹50L</option><option value="10000000">₹1 Cr</option></select></div>
        <button className="btn">Apply</button>
        <button type="button" className="btn alt" onClick={() => { setF(EMPTY); setApplied(EMPTY); }}>Clear</button>
      </form>
      <div className="meta">
        <label style={{ display: "flex", gap: 6, alignItems: "center", margin: 0 }}>
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Search as I move the map</label>
        <span>{data ? `${data.total} plot${data.total === 1 ? "" : "s"}${data.total > data.items.length ? ` (showing ${data.items.length})` : ""}` : ""}</span>
      </div>
      <div className="split">
        <div className="list">{data ? data.items.map((p) => <PlotCard key={p.id} plot={p} />) : <Loading error={error} />}</div>
        <MapView plots={data?.items ?? []} fit={!follow} onMove={setBounds} height={640} />
      </div>
    </div></section>
  );
}
