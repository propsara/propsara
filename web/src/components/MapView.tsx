import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { apiUrl, copyDate, useApcrdaStatus } from "../api";
import { APCRDA_LPS_APP } from "../config";
import { inr, type Plot } from "../types";

// Brand pin drawn in SVG, so there are no image files to fail to load.
const PIN_SVG = `<svg viewBox="0 0 38 48" width="38" height="48" aria-hidden="true">
  <defs><linearGradient id="spPinG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6e3a0"/><stop offset="1" stop-color="#c9962c"/></linearGradient></defs>
  <path d="M19 1.5C9.9 1.5 2.5 8.7 2.5 17.6 2.5 29.8 19 46 19 46s16.5-16.2 16.5-28.4C35.5 8.7 28.1 1.5 19 1.5z" fill="url(#spPinG)" stroke="#7a5a17" stroke-width="1.5"/>
  <path d="M19 9.5l7.2 6.3V24h-4.6v-5h-5.2v5h-4.6v-8.2z" fill="#0b2f3a"/></svg>`;
const pinIcon = L.divIcon({ className: "sp-pin", html: PIN_SVG, iconSize: [38, 48], iconAnchor: [19, 46], popupAnchor: [0, -42] });
// The selected plot's pin: navy with a white house, 1.18 times the size (spec 2026-12-16-search-full-map, R2.1).
const SELECTED_SVG = `<svg viewBox="0 0 38 48" width="45" height="57" aria-hidden="true">
  <path d="M19 1.5C9.9 1.5 2.5 8.7 2.5 17.6 2.5 29.8 19 46 19 46s16.5-16.2 16.5-28.4C35.5 8.7 28.1 1.5 19 1.5z" fill="#1d4b9c" stroke="#0b2f3a" stroke-width="1.5"/>
  <path d="M19 9.5l7.2 6.3V24h-4.6v-5h-5.2v5h-4.6v-8.2z" fill="#fff"/></svg>`;
const selectedIcon = L.divIcon({ className: "sp-pin is-selected", html: SELECTED_SVG, iconSize: [45, 57], iconAnchor: [22, 54] });

/** Leaflet gives pins a tab stop and role="button" but does nothing on Enter or Space: do what a click does. */
function onKeyPress(mk: L.Marker, act: () => void) {
  mk.on("keydown", (e: L.LeafletKeyboardEvent) => {
    if (e.originalEvent.key !== "Enter" && e.originalEvent.key !== " ") return;
    e.originalEvent.preventDefault();
    act();
  });
}

export interface Bounds { minLat: number; maxLat: number; minLng: number; maxLng: number }

interface Props {
  plots: Plot[];
  /** Fit the view to the markers whenever plots change. */
  fit?: boolean;
  onMove?: (b: Bounds) => void;
  height?: number | string;
  /** Draws a plot boundary as [lat, lng] points and zooms to it. */
  polygon?: [number, number][];
  /** With onSelect, a pin selects its plot instead of opening a popup, and a click on the map away from the pins clears it.
   * The selected plot is drawn on its own, never in a cluster, even when it is not in `plots` (spec 2026-12-16-search-full-map, R2). */
  selected?: Plot | null;
  onSelect?: (p: Plot | null) => void;
  /** Something laid over the map, such as the plot panel: a newly selected pin under it is panned clear. */
  keepClear?: HTMLElement | null;
  /** A control of the page's own, at the top of the top-right corner, above the LPS overlay box (R1.2). */
  cornerControl?: ReactNode;
}

// A legend swatch for a hatched zone (spec 2026-12-15-apcrda-local-copy, D10): lines in the zone's colour, as the map draws them.
const HATCH_ANGLES = { backward: [45], forward: [-45], horizontal: [0], vertical: [90], cross: [0, 90], "diagonal-cross": [45, -45] } as const;
function hatchCss(hatch: keyof typeof HATCH_ANGLES, color: string) {
  return HATCH_ANGLES[hatch].map((a) => `repeating-linear-gradient(${a}deg, ${color} 0 1px, transparent 1px 4px)`).join(", ");
}

export default function MapView({ plots, fit = true, onMove, height = 380, polygon, selected = null, onSelect, keepClear, cornerControl }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const moveCb = useRef(onMove);
  moveCb.current = onMove;
  const selectCb = useRef(onSelect);
  selectCb.current = onSelect;
  const navigate = useNavigate();
  const apcrda = useApcrdaStatus();

  useEffect(() => {
    const m = L.map(el.current!).setView([16.51, 80.52], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors", maxZoom: 19 }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on("moveend", () => {
      // A map that is hidden or not laid out yet has no real area, and its bounds would match no plots.
      if (!el.current || el.current.clientWidth < 50 || el.current.clientHeight < 50) return;
      const b = m.getBounds();
      moveCb.current?.({ minLat: b.getSouth(), maxLat: b.getNorth(), minLng: b.getWest(), maxLng: b.getEast() });
    });
    // A click on the map itself, not on a pin or a control, clears the selection.
    m.on("click", () => selectCb.current?.(null));
    map.current = m;
    // Keep the map correct when its box changes size (full-screen layout, window resize, the list sliding in or out).
    // The centre stays where it was, and the search for the new area waits until the size has settled.
    const ro = new ResizeObserver(() => m.invalidateSize({ debounceMoveend: true }));
    ro.observe(el.current!);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  // Pins are grouped into numbered clusters while zoomed out, so a busy map stays readable. Click a cluster to zoom into it.
  const pointsRef = useRef<Plot[]>([]);
  const selectedRef = useRef<Plot | null>(selected);
  const draw = useCallback(() => {
    const m = map.current, g = layer.current;
    if (!m || !g) return;
    // Drawing replaces every pin, so a pin that has the keyboard focus gets it back afterwards, selected or not.
    const active = document.activeElement as HTMLElement | null;
    const focused = active && el.current?.contains(active) ? active.dataset.plot : undefined;
    g.clearLayers();
    const sel = selectedRef.current;
    const pts = sel ? pointsRef.current.filter((p) => p.id !== sel.id) : pointsRef.current;
    const cluster = m.getZoom() < 16;
    const cells = new Map<string, Plot[]>();
    for (const p of pts) {
      const px = m.project([p.lat!, p.lng!], m.getZoom());
      const key = cluster ? `${Math.floor(px.x / 64)}:${Math.floor(px.y / 64)}` : String(p.id);
      (cells.get(key) ?? cells.set(key, []).get(key)!).push(p);
    }
    const pin = (p: Plot, icon: L.DivIcon, zIndexOffset = 0) => {
      const mk = L.marker([p.lat!, p.lng!], { icon, zIndexOffset, title: `${p.title}, ${inr(p.totalPrice)}` }).addTo(g);
      mk.getElement()?.setAttribute("data-plot", String(p.id));
      return mk;
    };
    for (const group of cells.values()) {
      if (group.length === 1) {
        const p = group[0];
        const mk = pin(p, pinIcon);
        if (selectCb.current) {
          mk.on("click", () => selectCb.current?.(p));
          onKeyPress(mk, () => selectCb.current?.(p));
          continue;
        }
        const pop = document.createElement("div");
        const a = document.createElement("a");
        a.href = `/plots/${p.id}`;
        a.textContent = p.title;
        a.onclick = (e) => { e.preventDefault(); navigate(`/plots/${p.id}`); };
        const info = document.createElement("div");
        info.textContent = `${inr(p.totalPrice)} · ${p.sizeSqYd} sq.yd · ${p.village}`;
        pop.append(a, info);
        mk.bindPopup(pop);
      } else {
        const lat = group.reduce((t, p) => t + p.lat!, 0) / group.length, lng = group.reduce((t, p) => t + p.lng!, 0) / group.length;
        const size = group.length < 10 ? 38 : group.length < 100 ? 46 : 54;
        const icon = L.divIcon({ className: "sp-cluster", html: `<span>${group.length}</span>`, iconSize: [size, size] });
        const bounds = L.latLngBounds(group.map((p) => [p.lat!, p.lng!] as [number, number]));
        const zoomIn = () => m.fitBounds(bounds.pad(0.3), { maxZoom: 17 });
        const mk = L.marker([lat, lng], { icon, keyboard: true, title: `${group.length} plots, zoom in` }).addTo(g).on("click", zoomIn);
        onKeyPress(mk, zoomIn);
      }
    }
    if (sel && sel.lat != null && sel.lng != null) {
      const mk = pin(sel, selectedIcon, 1000);
      mk.on("click", () => selectCb.current?.(sel));
      onKeyPress(mk, () => selectCb.current?.(sel));
    }
    if (focused) el.current?.querySelector<HTMLElement>(`[data-plot="${focused}"]`)?.focus({ preventScroll: true });
  }, [navigate]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.on("zoomend", draw);
    return () => { m.off("zoomend", draw); };
  }, [draw]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const pts = plots.filter((p) => p.lat != null && p.lng != null);
    pointsRef.current = pts;
    draw();
    if (fit && pts.length) m.fitBounds(pts.map((p) => [p.lat!, p.lng!] as [number, number]), { padding: [30, 30], maxZoom: 15 });
  }, [plots, fit, draw]);

  useEffect(() => { selectedRef.current = selected; draw(); }, [selected, draw]);

  // A pin selected under the plot panel moves up, clear of it (R2.4). Runs when the panel appears, which is on every selection.
  useEffect(() => {
    const m = map.current;
    if (!m || !keepClear || !selected || selected.lat == null || selected.lng == null) return;
    const box = keepClear.getBoundingClientRect(), c = m.getContainer().getBoundingClientRect();
    const tip = m.latLngToContainerPoint([selected.lat, selected.lng]);
    const x = c.left + tip.x, y = c.top + tip.y; // the pin's point; the pin is about 45 px wide and 57 px tall above it
    if (x > box.left - 24 && x < box.right + 24 && y > box.top - 6 && y - 57 < box.bottom) m.panBy([0, y - (box.top - 12)]);
  }, [selected, keepClear]);

  // The page's own control, placed first in the top-right corner whichever control was added first, and rendered by React into it.
  const [corner, setCorner] = useState<HTMLElement | null>(null);
  const hasCorner = cornerControl != null;
  useEffect(() => {
    const m = map.current;
    if (!m || !hasCorner) return;
    const box = L.DomUtil.create("div", "sp-corner");
    const ctl = new L.Control({ position: "topright" });
    ctl.onAdd = () => box;
    ctl.addTo(m);
    box.parentElement?.prepend(box);
    // Clicks on it must not reach the map, where they would clear the selection.
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    setCorner(box);
    return () => { ctl.remove(); setCorner(null); };
  }, [hasCorner]);

  // Overlay of LPS plot outlines, on by default, drawn by our server from its copy of APCRDA's records (spec 2026-12-15-apcrda-local-copy, R5).
  // Tiles carry no plot numbers or codes, and plots do not respond to clicks.
  useEffect(() => {
    const m = map.current;
    if (!m || !apcrda?.enabled || !apcrda.tiles) return;
    const { url, minZoom, maxZoom, bounds } = apcrda.tiles;
    const tiles = L.tileLayer(apiUrl(url), {
      minZoom, maxZoom, opacity: 0.85, zIndex: 350, ...(bounds ? { bounds: L.latLngBounds(bounds) } : {}),
      attribution: `LPS plots: <a href="${APCRDA_LPS_APP}" target="_blank" rel="noopener noreferrer">APCRDA (GIS @ Amaravati)</a>, copy of ${copyDate(apcrda.copiedAt)}`,
    });
    const ctl = new L.Control({ position: "topright" });
    let stopHint = () => {};
    ctl.onAdd = () => {
      const box = L.DomUtil.create("div", "sp-layer-box leaflet-bar");
      const row = L.DomUtil.create("label", "sp-layer-ctl", box);
      const cb = L.DomUtil.create("input", "", row) as HTMLInputElement;
      cb.type = "checkbox";
      L.DomUtil.create("span", "", row).textContent = " APCRDA LPS plots";
      // Only when the map is zoomed out past the overlay's range.
      const hint = L.DomUtil.create("div", "sp-layer-hint", box);
      hint.textContent = "Zoom in to see the plots";
      const showHint = () => { hint.hidden = !cb.checked || m.getZoom() >= minZoom; };
      m.on("zoomend", showHint);
      stopHint = () => m.off("zoomend", showHint);
      showHint();
      // The zones in the copy, with the LPS app's colours (R5.7).
      const legend = L.DomUtil.create("details", "sp-legend", box);
      legend.hidden = true;
      L.DomUtil.create("summary", "", legend).textContent = "Zones";
      const list = L.DomUtil.create("ul", "", legend);
      for (const z of apcrda.legend) {
        const li = L.DomUtil.create("li", "", list);
        const sw = L.DomUtil.create("i", "", li);
        sw.style.background = z.hatch && z.fill ? hatchCss(z.hatch, z.fill) : z.fill ?? "transparent";
        sw.style.borderColor = z.outline ?? "#6b5f4a";
        L.DomUtil.create("span", "", li).textContent = z.label;
      }
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.disableScrollPropagation(box);
      cb.onchange = () => { if (cb.checked) tiles.addTo(m); else tiles.remove(); legend.hidden = !cb.checked || !apcrda.legend.length; showHint(); };
      // On by default (R5.1, revised 17 Dec 2026); the visitor can untick it.
      cb.checked = true;
      cb.onchange(new Event("change"));
      return box;
    };
    ctl.addTo(m);
    return () => { stopHint(); tiles.remove(); ctl.remove(); };
  }, [apcrda]);

  useEffect(() => {
    const m = map.current;
    if (!m || !polygon || polygon.length < 3) return;
    const poly = L.polygon(polygon, { color: "#d4a937", weight: 3, fillColor: "#1d4b9c", fillOpacity: 0.25 }).addTo(m);
    m.fitBounds(poly.getBounds(), { padding: [40, 40], maxZoom: 19 });
    return () => { poly.remove(); };
  }, [polygon]);

  return <>
    <div ref={el} className="map" style={{ height }} />
    {corner && cornerControl ? createPortal(cornerControl, corner) : null}
  </>;
}
