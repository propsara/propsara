import { fmtNum } from "../units";
import type { ApcrdaPlot } from "../types";

const metres = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

/** Facing from the road side, plus what APCRDA's other layers show nearby. */
export default function ApcrdaFacts({ plot: p }: { plot: ApcrdaPlot }) {
  return (<>
    <h3 style={{ marginTop: 16 }}>Facing and roads</h3>
    {p.roadSides.length ? (
      <p>{p.suggestedFacing ? <b>{p.suggestedFacing} facing</b> : null}{p.suggestedFacing ? " · " : ""}
        {p.roadSides.map((r) => `${r.direction}: ${r.label}`).join(" · ")}
        <span className="muted"> (worked out from the plot's neighbours, so confirm on site)</span></p>
    ) : <p className="muted">No road is recorded next to this plot.</p>}

    {p.allocations.length > 0 && (<>
      <h3 style={{ marginTop: 16 }}>Nearby allotments (APCRDA)</h3>
      <ul className="checks">{p.allocations.map((a) => (
        <li key={a.name} className="ok"><b>{a.name}</b><span>{a.kind ? `${a.kind} · ` : ""}{a.distanceM === 0 ? "adjoins the plot" : `about ${metres(a.distanceM)} away`}</span></li>))}</ul>
    </>)}

    {p.hazards.length > 0 && (<>
      <h3 style={{ marginTop: 16 }}>Worth checking nearby</h3>
      <ul className="checks">{p.hazards.map((h, i) => (
        <li key={i} className="maybe"><b>{h.kind}{h.name ? `: ${h.name}` : ""}</b><span>{h.distanceM === 0 ? "on or next to the plot" : `about ${metres(h.distanceM)} away`}</span></li>))}</ul>
    </>)}
    {p.allottedSqYd != null && p.lengthFt != null && p.widthFt != null && (
      <p className="muted" style={{ marginTop: 12 }}>Recorded size: {fmtNum(p.allottedSqYd)} sq.yd, about {p.lengthFt} × {p.widthFt} ft.</p>)}
  </>);
}
