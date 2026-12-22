import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { api, useGet } from "../api";
import { Loading } from "../components/bits";
import Icon from "../components/Icon";
import MapView, { type Bounds } from "../components/MapView";
import PlotCard from "../components/PlotCard";
import PlotPanel from "../components/PlotPanel";
import { FACINGS, type Meta, type Plot, type PlotPage } from "../types";
import { T, useT } from "../i18n";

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

/** A filter in the bar: a native select with the filter's name inside the control, before the chosen value, and tinted
 * when a value is chosen (spec 2026-12-16-search-full-map, R4.2, R4.3). The label wraps the select, so a click on the name opens it. */
function FilterSelect({ name, value, onChange, children }: { name: string; value: string; onChange(v: string): void; children: ReactNode }) {
  const { t } = useT();
  const label = t(name);
  const nameEl = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  // The chosen value starts after the name, whose width depends on the language and on the font having loaded.
  useLayoutEffect(() => {
    let live = true;
    const measure = () => { if (live) setWidth(nameEl.current?.offsetWidth ?? 0); };
    measure();
    void document.fonts?.ready.then(measure);
    return () => { live = false; };
  }, [label]);
  return (
    <label className={"fsel" + (value ? " on" : "")} style={{ "--lw": `${width}px` } as CSSProperties}>
      <span ref={nameEl}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </label>
  );
}

const KEYS = ["type", "village", "facing", "minSize", "maxSize", "maxPrice", "q", "sort"] as const;
/** The keys that decide which plots match. The sort order only changes which come first. */
const FILTERS = KEYS.filter((k) => k !== "sort");

export default function Search() {
  const [sp, setSp] = useSearchParams();
  const { t } = useT();
  const meta = useGet<Meta>("/meta");
  // The first load, and every change of filters, searches the whole area and fits the map to the plots it finds (R6). Then the list
  // follows the map again: pan or zoom and it updates. A change is noticed however it comes (a filter, Clear filters, Back, a link).
  const [fitting, setFitting] = useState(true);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const filters = FILTERS.map((k) => sp.get(k) ?? "").join("|");
  const [seenFilters, setSeenFilters] = useState(filters);
  if (seenFilters !== filters) { setSeenFilters(filters); setFitting(true); setBounds(null); }
  const [more, setMore] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  // Two views (R1): map and list, or the map alone (`view=map`). The view is in the address, so a link keeps it and Back returns to the
  // previous one. On a larger screen the map is always there and the list slides out of the way. On a phone the screen is too small
  // for both: the list comes first and the map is the other view.
  const mobile = useMobile();
  const mapOnly = sp.get("view") === "map";
  const showMap = !mobile || mapOnly;
  const showList = !mobile || !mapOnly;
  // On a phone, a map that is not on screen must not narrow the search to its area, so switching views searches the whole area again.
  // On a larger screen the map stays as it was (R1.3).
  const [seenView, setSeenView] = useState(mapOnly);
  if (seenView !== mapOnly) {
    setSeenView(mapOnly);
    if (mobile) { setBounds(null); setFitting(true); }
  }
  const setView = (map: boolean) => {
    const n = new URLSearchParams(sp);
    if (map) n.set("view", "map"); else n.delete("view");
    setSp(n); // a new history entry, unlike filter changes
  };

  // The plot picked on the map (R2). The whole plot is kept, so its pin and panel stay while the map moves, even after it leaves the results.
  const [selected, setSelected] = useState<Plot | null>(null);
  const selectedNow = useRef(selected);
  selectedNow.current = selected;
  const [panelEl, setPanelEl] = useState<HTMLDivElement | null>(null);
  const mapCol = useRef<HTMLDivElement>(null);
  const deselect = (focusMap: boolean) => {
    setSelected(null);
    // Focus was in the panel, which is gone: give it to the map rather than lose it.
    if (focusMap) mapCol.current?.querySelector<HTMLElement>(".leaflet-container")?.focus({ preventScroll: true });
  };

  // One screen: map and plots side by side. The footer is hidden so the map gets the full height.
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
  if (!fitting && bounds && showMap) Object.entries(bounds).forEach(([k, v]) => params.set(k, String(v)));
  const path = "/plots?" + params.toString();
  const { data, from, error } = useGet<PlotPage>(path);
  // The whole area's results for these filters are in (not the last search's, which stay on screen while this one loads):
  // the map fits itself to them, and from then on searches use the visible area.
  const fitNow = fitting && !!data && from === path;
  useEffect(() => { if (fitNow) setFitting(false); }, [fitNow]);

  /** The search for the plots that match the filters, anywhere, without the sort order or a limit. */
  const matching = () => { const q = new URLSearchParams(); FILTERS.forEach((k) => sp.get(k) && q.set(k, sp.get(k)!)); return q; };
  const narrowed = FILTERS.some((k) => sp.get(k));

  // After a filter change, the selection stays only if its plot still matches (R2.5). The results show at most the first 50 plots,
  // so the server is asked about this plot alone, by a tiny area around its pin.
  useEffect(() => {
    const s = selectedNow.current;
    if (!s || s.lat == null || s.lng == null) return;
    const q = matching();
    const near = { minLat: s.lat - 1e-7, maxLat: s.lat + 1e-7, minLng: s.lng - 1e-7, maxLng: s.lng + 1e-7 };
    Object.entries(near).forEach(([k, v]) => q.set(k, String(v)));
    q.set("limit", "50");
    let live = true;
    api<PlotPage>("GET", "/plots?" + q.toString()).then(
      (r) => { if (live && !r.items.some((p) => p.id === s.id)) setSelected((cur) => (cur?.id === s.id ? null : cur)); },
      () => { /* keep the selection if the check fails */ },
    );
    return () => { live = false; };
  }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps -- only a change of filters starts a check

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    v ? n.set(k, v) : n.delete(k);
    setSp(n, { replace: true });
  };
  const val = (k: string) => sp.get(k) ?? "";
  const extra = ["minSize", "maxSize", "maxPrice", "sort"].filter((k) => sp.get(k)).length;
  const filtered = KEYS.some((k) => sp.get(k));
  const clear = () => {
    setMore(false);
    setSp(mapOnly ? { view: "map" } : {}, { replace: true }); // clearing the filters keeps the view
  };

  // No plots shown (R7): say whether none match anywhere, or none are in the part of the map on screen. When a search of the map's
  // area finds none, the whole area is asked once more whether any plot matches (one plot is enough to know).
  const areaEmpty = !!data && data.total === 0 && /[?&]minLat=/.test(from ?? "");
  const anyQuery = matching(); anyQuery.set("limit", "1");
  const anywherePath = areaEmpty ? "/plots?" + anyQuery.toString() : null;
  const anywhere = useGet<PlotPage>(anywherePath);
  const nothing: "elsewhere" | "unmatched" | "unlisted" | null =
    !data || data.total > 0 || (fitting && from !== path) ? null // plots to show, or new results on their way
      : !areaEmpty ? (narrowed ? "unmatched" : "unlisted")
        : !anywhere.data || anywhere.from !== anywherePath ? null // still asking
          : anywhere.data.total > 0 ? "elsewhere" : narrowed ? "unmatched" : "unlisted";
  const noPlots = nothing && (
    <div className="noplots" role="status">
      <p>{t(nothing === "elsewhere" ? "No plots in this part of the map." : nothing === "unmatched" ? "No plots match your filters." : "No plots are listed yet.")}</p>
      {/* Back to the plots: the whole area again, with the map zoomed to them, as after a filter change (R6.1). */}
      {nothing === "elsewhere" && <button type="button" className="btn alt sm" onClick={() => { setBounds(null); setFitting(true); }}>
        <T>{narrowed ? "Show all matching plots" : "Show all plots"}</T></button>}
      {nothing === "unmatched" && <button type="button" className="btn alt sm" onClick={clear}><Icon name="close" size={16} /> <T>Clear filters</T></button>}
    </div>
  );

  const total = data?.total ?? 0;
  const plotsWord = t(total === 1 ? "plot" : "plots");
  // The map's own button switches the views on a larger screen (R1.2, R1.6); a phone has the floating button instead (R3.1).
  const mapButton = mobile ? null : (
    <button type="button" className="map-toggle" aria-controls="results" aria-expanded={!mapOnly}
      aria-label={mapOnly ? `${t("Show list")}, ${total} ${plotsWord}` : t("Expand map")} onClick={() => setView(!mapOnly)}>
      <Icon name={mapOnly ? "list" : "expand"} size={18} />
      {mapOnly ? <><T>Show list</T> <span className="n">({total})</span></> : <T>Expand map</T>}
    </button>
  );

  return (
    <div className="mapapp" data-view={mapOnly ? "map" : "split"}>
      <div className="mapbar">
        <div className="fbar">
          <FilterSelect name="Type" value={val("type")} onChange={(v) => set("type", v)}>
            <option value="">{t("Any")}</option><option value="Residential">{t("Residential")}</option><option value="Commercial">{t("Commercial")}</option>
          </FilterSelect>
          <FilterSelect name="Location" value={val("village")} onChange={(v) => set("village", v)}>
            <option value="">{t("Any")}</option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}
          </FilterSelect>
          <FilterSelect name="Facing" value={val("facing")} onChange={(v) => set("facing", v)}>
            <option value="">{t("Any")}</option>{FACINGS.map((f) => <option key={f}>{f}</option>)}
          </FilterSelect>
          <div className="pop" ref={popRef}>
            <button type="button" className={"btn alt fbtn" + (extra ? " on" : "")} aria-expanded={more} aria-haspopup="dialog" onClick={() => setMore(!more)}><Icon name="sliders" size={16} /> <T>Filters</T>{extra ? ` (${extra})` : ""}</button>
            {/* On a phone the menu is a sheet from the bottom of the screen, over a shade that closes it (R4.5). */}
            {more && <div className="pop-shade" aria-hidden="true" onClick={() => setMore(false)} />}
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
          {filtered && <button type="button" className="fclear" onClick={clear}><Icon name="close" size={16} /> <T>Clear filters</T></button>}
        </div>
        {data && <div className="plot-count" aria-live="polite"><b>{data.total}</b> {plotsWord}{data.items.length < data.total && <span> · first {data.items.length}</span>}</div>}
      </div>
      {!data ? <div className="wrap"><Loading error={error} /></div> : (
        <div className="mapsplit" data-view={mapOnly ? "map" : "split"}>
          {showMap && (
            // Escape clears the selection while the focus is on the map or in the panel (R2.5).
            <div className="mapcol" ref={mapCol} onKeyDown={(e) => { if (e.key === "Escape" && selected) deselect(!!panelEl?.contains(document.activeElement)); }}>
              <MapView plots={data.items} fit={fitNow} onMove={setBounds} height="100%" selected={selected} onSelect={setSelected} keepClear={panelEl} cornerControl={mapButton} />
              {/* In map and list the selected plot is shown by its card; with the map alone, by the panel (R2.3, R2.4). */}
              {selected && mapOnly && <PlotPanel key={selected.id} ref={setPanelEl} plot={selected} compact={mobile} onClose={() => deselect(true)} />}
              {/* With the list hidden, the message about no plots goes over the map (R7.3). */}
              {mapOnly && noPlots}
            </div>
          )}
          {showList && <div className="list" id="results">{data.items.length === 0 ? !mapOnly && noPlots
            : data.items.map((p) => <PlotCard key={p.id} plot={p} row selected={!mapOnly && p.id === selected?.id} />)}</div>}
          {mobile && <button type="button" className="float-toggle" onClick={() => setView(!mapOnly)}>
            <Icon name={mapOnly ? "list" : "map"} size={18} /> <T>{mapOnly ? "List" : "Map"}</T></button>}
        </div>)}
    </div>
  );
}
