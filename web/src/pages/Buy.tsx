import { useSearchParams } from "react-router-dom";
import { useGet } from "../api";
import { Loading, Pager, PlotGrid } from "../components/bits";
import { FACINGS, type Meta, type PlotPage } from "../types";

const KEYS = ["type", "village", "facing", "minSize", "maxPrice", "q", "sort", "page"] as const;

export default function Buy() {
  const [sp, setSp] = useSearchParams();
  const meta = useGet<Meta>("/meta");
  const params = new URLSearchParams();
  KEYS.forEach((k) => sp.get(k) && params.set(k, sp.get(k)!));
  params.set("limit", "12");
  const { data, error } = useGet<PlotPage>("/plots?" + params.toString());

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    v ? n.set(k, v) : n.delete(k);
    if (k !== "page") n.delete("page");
    setSp(n);
  };
  const val = (k: string) => sp.get(k) ?? "";

  return (
    <section><div className="wrap">
      <h1>Plots for sale</h1>
      <div className="panel filters" style={{ marginBottom: 20 }}>
        <div><label htmlFor="b-q">Search</label><input id="b-q" value={val("q")} placeholder="Title, village, landmark" onChange={(e) => set("q", e.target.value)} /></div>
        <div><label htmlFor="b-type">Type</label><select id="b-type" value={val("type")} onChange={(e) => set("type", e.target.value)}>
          <option value="">Any</option><option>Residential</option><option>Commercial</option></select></div>
        <div><label htmlFor="b-vil">Location</label><select id="b-vil" value={val("village")} onChange={(e) => set("village", e.target.value)}>
          <option value="">Any</option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
        <div><label htmlFor="b-face">Facing</label><select id="b-face" value={val("facing")} onChange={(e) => set("facing", e.target.value)}>
          <option value="">Any</option>{FACINGS.map((f) => <option key={f}>{f}</option>)}</select></div>
        <div><label htmlFor="b-size">Min size (sq.yd)</label><select id="b-size" value={val("minSize")} onChange={(e) => set("minSize", e.target.value)}>
          <option value="">Any</option>{[120, 150, 200, 300, 500].map((n) => <option key={n}>{n}</option>)}</select></div>
        <div><label htmlFor="b-price">Max price</label><select id="b-price" value={val("maxPrice")} onChange={(e) => set("maxPrice", e.target.value)}>
          <option value="">Any</option><option value="2500000">Under ₹25L</option><option value="5000000">Under ₹50L</option><option value="10000000">Under ₹1 Cr</option></select></div>
        <div><label htmlFor="b-sort">Sort</label><select id="b-sort" value={val("sort")} onChange={(e) => set("sort", e.target.value)}>
          <option value="">Newest</option><option value="lo">Price: low to high</option><option value="hi">Price: high to low</option></select></div>
        <button className="btn alt" onClick={() => setSp({})}>Clear</button>
      </div>
      {data ? (<>
        <div className="meta"><span>{data.total} plot{data.total === 1 ? "" : "s"}</span></div>
        <PlotGrid data={data} />
        <Pager page={data.page} total={data.total} limit={data.limit} onPage={(p) => set("page", String(p))} />
      </>) : <Loading error={error} />}
    </div></section>
  );
}
