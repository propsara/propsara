import { inr, type Plot } from "../types";

/** Small chip for cards: how this plot's price compares with similar listings. */
export function FairChip({ p }: { p: Pick<Plot, "fairPrice"> }) {
  const f = p.fairPrice;
  if (!f) return null;
  if (f.label === "near") return <span title={`Typical ₹${f.medianPerSqYd.toLocaleString("en-IN")}/sq.yd for ${f.basis}`}>Near average price</span>;
  const good = f.label === "below";
  return (
    <span className={good ? "tag-ok" : "tag-warn"} title={`Typical ₹${f.medianPerSqYd.toLocaleString("en-IN")}/sq.yd for ${f.basis}`}>
      {Math.abs(f.diffPct)}% {good ? "below" : "above"} average
    </span>
  );
}

export function DropTag({ p }: { p: Pick<Plot, "priceDrop"> }) {
  if (!p.priceDrop) return null;
  return <span className="tag-drop" title={`Was ₹${p.priceDrop.fromPerSqYd.toLocaleString("en-IN")}/sq.yd`}>↓ {p.priceDrop.pct}% price drop</span>;
}

/** The longer explanation on the plot page. */
export function PriceCheck({ plot: p }: { plot: Plot }) {
  const f = p.fairPrice;
  if (!f) return null;
  // Position of this plot on a scale from 40% below to 40% above the typical price.
  const pos = Math.max(2, Math.min(98, 50 + (f.diffPct / 40) * 50));
  const verdict = f.label === "near" ? "close to the typical price"
    : `${Math.abs(f.diffPct)}% ${f.label === "below" ? "below" : "above"} the typical price`;
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <h3>Price check</h3>
      <p>₹{p.pricePerSqYd.toLocaleString("en-IN")} per sq.yd is <b>{verdict}</b> of ₹{f.medianPerSqYd.toLocaleString("en-IN")} per sq.yd for {f.basis}.</p>
      <div className="fairbar" aria-hidden="true"><span className="mid" /><span className="dot" style={{ left: `${pos}%` }} /></div>
      <div className="fairscale"><span>cheaper</span><span>typical</span><span>pricier</span></div>
      <p className="muted" style={{ marginTop: 10 }}>Based on the asking prices of {f.comps} live listings on SaraProps, not on sale prices. A plot can be priced differently for good reasons, such as a corner, a wider road or a better location, so use this as a starting point for your questions.</p>
    </div>
  );
}

const when = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Total price over time, with the list of changes underneath. */
export function PriceHistory({ history }: { history: NonNullable<Plot["priceHistory"]> }) {
  if (history.length === 0) return null;
  if (history.length === 1) {
    return <p className="muted">Price unchanged since it was listed on {when(history[0].at)}.</p>;
  }
  const W = 320, H = 90, pad = 10;
  const vals = history.map((h) => h.totalPrice);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const t0 = new Date(history[0].at).getTime(), t1 = new Date(history[history.length - 1].at).getTime(), tspan = t1 - t0 || 1;
  const pts = history.map((h) => [pad + ((new Date(h.at).getTime() - t0) / tspan) * (W - 2 * pad), H - pad - ((h.totalPrice - lo) / span) * (H - 2 * pad)]);
  const changes = history.slice(1).map((h, i) => ({ ...h, prev: history[i] }));
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <h3>Price history</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className="spark" role="img" aria-label={`Price changed ${changes.length} time${changes.length === 1 ? "" : "s"}`}>
        <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="4" />)}
      </svg>
      <ul className="checks">
        {changes.reverse().map((c) => {
          const down = c.pricePerSqYd < c.prev.pricePerSqYd, up = c.pricePerSqYd > c.prev.pricePerSqYd;
          return (
            <li key={c.at} className={down ? "ok" : up ? "maybe" : "no"}>
              <b>{inr(c.totalPrice)}{down ? " ↓" : up ? " ↑" : ""}</b>
              <span>{when(c.at)} · ₹{c.prev.pricePerSqYd.toLocaleString("en-IN")} to ₹{c.pricePerSqYd.toLocaleString("en-IN")} per sq.yd{c.sizeSqYd !== c.prev.sizeSqYd ? ` · size changed to ${c.sizeSqYd} sq.yd` : ""}</span>
            </li>);
        })}
      </ul>
    </div>
  );
}
