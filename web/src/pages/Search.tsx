import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import Icon from "../components/Icon";
import MapView, { type Bounds } from "../components/MapView";
import PlotCard from "../components/PlotCard";
import { FACINGS, type Meta, type PlotPage } from "../types";
import { T } from "../i18n";

/** True on phone-sized screens, and stays in step when the window is resized or rotated. */
function useMobile(query = "(max-width: 900px)") {
  const [mobile, setMobile] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMobile(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return mobile;
}

const KEYS = ["type", "village", "facing", "minSize", "maxSize", "maxPrice", "q", "sort"] as const;

export default function Search() {
  const [sp, setSp] = useSearchParams();
  const meta = useGet<Meta>("/meta");
  // The first load fits the map to the matching plots. After that the list always follows the map: pan or zoom and it updates.
  const [first, setFirst] = useState(true);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [more, setMore] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  // On a phone the list comes first and the map is a toggle: the screen is too small for both, and a map
  // that is not on screen must not narrow the search to its area. On a larger screen both are always shown.
  const mobile = useMobile();
  const [view, setView] = useState<"list" | "map">("list");
  const showMap = !mobile || view === "map";
  const showList = !mobile || view === "list";
  const switchView = (v: "list" | "map") => { setView(v); setBounds(null); setFirst(true); };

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
  if (!first && bounds && showMap) Object.entries(bounds).forEach(([k, v]) => params.set(k, String(v)));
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
  const filtered = KEYS.some((k) => sp.get(k));
  const clear = () => { setFirst(true); setBounds(null); setSp({}, { replace: true }); setMore(false); };

  return (
    <div className="mapapp">
      <div className="mapbar">
        <div className="filters compact">
          <div><label htmlFor="b-type"><T>Type</T></label><select id="b-type" value={val("type")} onChange={(e) => set("type", e.target.value)}>
            <option value=""><T>Any</T></option><option value="Residential"><T>Residential</T></option><option value="Commercial"><T>Commercial</T></option></select></div>
          <div><label htmlFor="b-vil"><T>Location</T></label><select id="b-vil" value={val("village")} onChange={(e) => set("village", e.target.value)}>
            <option value=""><T>Any</T></option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
          <div><label htmlFor="b-face"><T>Facing</T></label><select id="b-face" value={val("facing")} onChange={(e) => set("facing", e.target.value)}>
            <option value=""><T>Any</T></option>{FACINGS.map((f) => <option key={f}>{f}</option>)}</select></div>
          {filtered && <div className="clear-filters"><button type="button" className="btn alt" onClick={clear}><Icon name="close" size={16} /> <T>Clear filters</T></button></div>}
          <div className="pop" ref={popRef}>
            <button type="button" className="btn alt" aria-expanded={more} aria-haspopup="dialog" onClick={() => setMore(!more)}><Icon name="sliders" size={16} /> Filters{extra ? ` (${extra})` : ""}</button>
            {more && <div className="pop-panel" role="dialog" aria-label="More filters">
              <div><label htmlFor="b-min"><T>Min size (sq.yd)</T></label><select id="b-min" value={val("minSize")} onChange={(e) => set("minSize", e.target.value)}>
                <option value=""><T>Any</T></option>{[120, 150, 200, 300, 500, 1000].map((n) => <option key={n}>{n}</option>)}</select></div>
              <div><label htmlFor="b-max"><T>Max size (sq.yd)</T></label><select id="b-max" value={val("maxSize")} onChange={(e) => set("maxSize", e.target.value)}>
                <option value=""><T>Any</T></option>{[150, 200, 300, 500, 1000, 2000].map((n) => <option key={n}>{n}</option>)}</select></div>
              <div><label htmlFor="b-price"><T>Max price</T></label><select id="b-price" value={val("maxPrice")} onChange={(e) => set("maxPrice", e.target.value)}>
                <option value=""><T>Any</T></option><option value="2500000"><T>Under ₹25L</T></option><option value="5000000"><T>Under ₹50L</T></option><option value="10000000"><T>Under ₹1 Cr</T></option></select></div>
              <div><label htmlFor="b-sort"><T>Sort</T></label><select id="b-sort" value={val("sort")} onChange={(e) => set("sort", e.target.value)}>
                <option value=""><T>Newest</T></option><option value="lo"><T>Price: low to high</T></option><option value="hi"><T>Price: high to low</T></option></select></div>
              <div className="pop-actions">
                <button type="button" className="btn alt sm" onClick={clear}><T>Clear all</T></button>
                <button type="button" className="btn sm" onClick={() => setMore(false)}><T>Done</T></button>
              </div>
            </div>}
          </div>
          {mobile && <div className="view-toggle" role="group" aria-label="Results view">
            <button type="button" className={"btn sm " + (view === "list" ? "" : "alt")} aria-pressed={view === "list"} onClick={() => switchView("list")}><T>List</T></button>
            <button type="button" className={"btn sm " + (view === "map" ? "" : "alt")} aria-pressed={view === "map"} onClick={() => switchView("map")}><T>Map</T></button>
          </div>}
          {data && <div className="plot-count" aria-live="polite"><b>{data.total}</b> <T>{data.total === 1 ? "plot" : "plots"}</T>{data.items.length < data.total && <span className="muted"> · first {data.items.length}</span>}</div>}
        </div>
      </div>
      {!data ? <div className="wrap"><Loading error={error} /></div> : (
        <div className={"mapsplit" + (mobile && showMap ? " map-only" : "")}>
          {showMap && <MapView plots={data.items} fit={first} onMove={setBounds} height="100%" />}
          {showList && <div className="list">{data.items.length === 0 ? <p className="muted" style={{ padding: 16 }}><T>No plots match. Try clearing a filter.</T></p> : data.items.map((p) => <PlotCard key={p.id} plot={p} row />)}</div>}
        </div>)}
    </div>
  );
}
