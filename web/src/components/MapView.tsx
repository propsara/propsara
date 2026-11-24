import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import icon from "leaflet/dist/images/marker-icon.png";
import icon2x from "leaflet/dist/images/marker-icon-2x.png";
import shadow from "leaflet/dist/images/marker-shadow.png";
import { inr, type Plot } from "../types";

L.Icon.Default.mergeOptions({ iconUrl: icon, iconRetinaUrl: icon2x, shadowUrl: shadow });

export interface Bounds { minLat: number; maxLat: number; minLng: number; maxLng: number }

interface Props {
  plots: Plot[];
  /** Fit the view to the markers whenever plots change. */
  fit?: boolean;
  onMove?: (b: Bounds) => void;
  height?: number;
  /** Draws a plot boundary as [lat, lng] points and zooms to it. */
  polygon?: [number, number][];
}

export default function MapView({ plots, fit = true, onMove, height = 380, polygon }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const moveCb = useRef(onMove);
  moveCb.current = onMove;
  const navigate = useNavigate();

  useEffect(() => {
    const m = L.map(el.current!).setView([16.51, 80.52], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors", maxZoom: 19 }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on("moveend", () => {
      const b = m.getBounds();
      moveCb.current?.({ minLat: b.getSouth(), maxLat: b.getNorth(), minLng: b.getWest(), maxLng: b.getEast() });
    });
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const pts = plots.filter((p) => p.lat != null && p.lng != null);
    for (const p of pts) {
      const pop = document.createElement("div");
      const a = document.createElement("a");
      a.href = `/plots/${p.id}`;
      a.textContent = p.title;
      a.onclick = (e) => { e.preventDefault(); navigate(`/plots/${p.id}`); };
      const info = document.createElement("div");
      info.textContent = `${inr(p.totalPrice)} · ${p.sizeSqYd} sq.yd · ${p.village}`;
      pop.append(a, info);
      L.marker([p.lat!, p.lng!]).addTo(g).bindPopup(pop);
    }
    if (fit && pts.length) m.fitBounds(pts.map((p) => [p.lat!, p.lng!] as [number, number]), { padding: [30, 30], maxZoom: 15 });
  }, [plots, fit, navigate]);

  useEffect(() => {
    const m = map.current;
    if (!m || !polygon || polygon.length < 3) return;
    const poly = L.polygon(polygon, { color: "#d4a937", weight: 3, fillColor: "#1d4b9c", fillOpacity: 0.25 }).addTo(m);
    m.fitBounds(poly.getBounds(), { padding: [40, 40], maxZoom: 19 });
    return () => { poly.remove(); };
  }, [polygon]);

  return <div ref={el} className="map" style={{ height }} />;
}
