import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorText } from "../api";
import PlotCard from "../components/PlotCard";
import { inr, type Plot } from "../types";

interface Result {
  plot: Plot;
  village: { village: string; count: number; avgPricePerSqYd: number; minTotal: number; maxTotal: number };
  nearby: (Plot & { distanceKm: number })[];
}

export default function PlotCode() {
  const [code, setCode] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function lookup(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setRes(null);
    try { setRes(await api<Result>("GET", `/plot-code/${encodeURIComponent(code.trim())}`)); }
    catch (x) { setErr(errorText(x)); }
    finally { setBusy(false); }
  }

  return (
    <section><div className="wrap">
      <div className="narrow">
      <h1>Plot code lookup</h1>
      <p className="muted">Enter a plot code (for example <code>SP-MAN-1000</code>) to see its details, area price context and nearby plots.</p>
      <form className="stack" onSubmit={lookup}>
        <div><label htmlFor="pc">Plot code</label><input id="pc" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={40} /></div>
        <button className="btn" disabled={busy}>{busy ? "Searching…" : "Search"}</button>
      </form>
      {err && <div className="alert" style={{ marginTop: 16 }}>{err}</div>}
      </div>
      {res && (<div style={{ marginTop: 24 }}>
        <div className="two">
          <div className="panel">
            <h2>{res.plot.title}</h2>
            <dl className="kv">
              <dt>Plot code</dt><dd>{res.plot.plotCode}</dd>
              <dt>Location</dt><dd>{res.plot.village}{res.plot.landmark ? ` · ${res.plot.landmark}` : ""}</dd>
              <dt>Area</dt><dd>{res.plot.sizeSqYd} sq.yd · {res.plot.facing} facing</dd>
              <dt>Price</dt><dd>{inr(res.plot.totalPrice)} (₹{res.plot.pricePerSqYd.toLocaleString("en-IN")}/sq.yd)</dd>
            </dl>
            <p><Link className="btn" to={`/plots/${res.plot.id}`}>View listing</Link></p>
          </div>
          <div className="panel">
            <h3>{res.village.village} price context</h3>
            <dl className="kv">
              <dt>Listings</dt><dd>{res.village.count}</dd>
              <dt>Average</dt><dd>₹{res.village.avgPricePerSqYd.toLocaleString("en-IN")}/sq.yd</dd>
              <dt>Range</dt><dd>{inr(res.village.minTotal)} – {inr(res.village.maxTotal)}</dd>
              <dt>This plot vs avg</dt><dd>{Math.round((res.plot.pricePerSqYd / res.village.avgPricePerSqYd - 1) * 100)}%</dd>
            </dl>
          </div>
        </div>
        {res.nearby.length > 0 && (<>
          <h2 style={{ marginTop: 24 }}>Nearby plots</h2>
          <div className="grid">{res.nearby.map((n) => <PlotCard key={n.id} plot={n} distanceKm={n.distanceKm} />)}</div>
        </>)}
      </div>)}
    </div></section>
  );
}
