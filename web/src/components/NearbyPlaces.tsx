import { T } from "../i18n";

/** Landmarks buyers in the Amaravati region ask about. Coordinates are approximate (to a few hundred metres), so distances are a guide only. */
const PLACES: { name: string; kind: "Government" | "Transport" | "City" | "Education" | "Landmark"; lat: number; lng: number }[] = [
  { name: "AP Secretariat & Assembly", kind: "Government", lat: 16.5127, lng: 80.5138 },
  { name: "AP High Court", kind: "Government", lat: 16.5003, lng: 80.5121 },
  { name: "Vijayawada Junction (railway)", kind: "Transport", lat: 16.5183, lng: 80.62 },
  { name: "Vijayawada Airport (Gannavaram)", kind: "Transport", lat: 16.5304, lng: 80.7968 },
  { name: "Vijayawada city (Benz Circle)", kind: "City", lat: 16.499, lng: 80.655 },
  { name: "Guntur city", kind: "City", lat: 16.3067, lng: 80.4365 },
  { name: "Mangalagiri", kind: "City", lat: 16.4307, lng: 80.5525 },
  { name: "Tadepalli", kind: "City", lat: 16.477, lng: 80.6 },
  { name: "Prakasam Barrage", kind: "Landmark", lat: 16.5063, lng: 80.6078 },
  { name: "Undavalli Caves", kind: "Landmark", lat: 16.497, lng: 80.584 },
  { name: "Amaravati town (Amareswara temple)", kind: "Landmark", lat: 16.5738, lng: 80.3578 },
  { name: "VIT-AP University", kind: "Education", lat: 16.4948, lng: 80.4996 },
  { name: "SRM University AP", kind: "Education", lat: 16.4636, lng: 80.5072 },
];

const km = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const r = Math.PI / 180, dLat = (bLat - aLat) * r, dLng = (bLng - aLng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

/** Distance and a rough drive time to the places that matter, nearest first. */
export default function NearbyPlaces({ lat, lng }: { lat: number; lng: number }) {
  const rows = PLACES.map((p) => {
    const d = km(lat, lng, p.lat, p.lng);
    // Roads are longer than the straight line (about 1.35x); 35 km/h is a fair average for this region.
    return { ...p, d, mins: Math.max(2, Math.round(((d * 1.35) / 35) * 60)) };
  }).sort((a, b) => a.d - b.d).slice(0, 8);
  const time = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim());
  return (
    <div className="dcard" id="nearby">
      <h2><T>Nearby places</T></h2>
      <ul className="near-list">
        {rows.map((r) => (
          <li key={r.name}>
            <span className="tag">{r.kind}</span>
            <span className="near-name">{r.name}</span>
            <span className="near-d"><b>{r.d.toFixed(1)} km</b><span className="muted tiny"> · ~{time(r.mins)} drive</span></span>
          </li>))}
      </ul>
      <p className="muted tiny" style={{ margin: "8px 0 0" }}>Straight-line distance from the map pin, with a rough drive time. Check the route before you plan a visit.</p>
    </div>
  );
}
