import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import PlotCard from "../components/PlotCard";
import type { Meta, PlotPage } from "../types";

const TYPES = [["", "All plots"], ["Residential", "Residential"], ["Commercial", "Commercial"]] as const;

export default function Home() {
  const navigate = useNavigate();
  const meta = useGet<Meta>("/meta");
  const latest = useGet<PlotPage>("/plots?limit=4");
  const [q, setQ] = useState({ type: "", village: "", maxPrice: "" });

  function search(e: FormEvent) {
    e.preventDefault();
    const sp = new URLSearchParams(Object.entries(q).filter(([, v]) => v));
    navigate("/buy?" + sp.toString());
  }

  return (
    <>
      <div className="hero"><div className="wrap">
        <span className="eyebrow">Verified plots · Direct contact</span>
        <h1>Find land you'll be proud to <em>own</em></h1>
        <p className="lead">Search verified residential and commercial plots, explore them on the map, look up any plot code, and talk to us directly on WhatsApp.</p>

        <form className="searchbar" onSubmit={search}>
          <div className="seg" role="tablist" aria-label="Property type">
            {TYPES.map(([v, l]) => (
              <button type="button" key={v} role="tab" aria-selected={q.type === v} className={q.type === v ? "on" : ""} onClick={() => setQ({ ...q, type: v })}>{l}</button>))}
          </div>
          <div className="row">
            <div><label htmlFor="h-vil">Location</label>
              <select id="h-vil" value={q.village} onChange={(e) => setQ({ ...q, village: e.target.value })}>
                <option value="">Any location</option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
            <div><label htmlFor="h-price">Budget</label>
              <select id="h-price" value={q.maxPrice} onChange={(e) => setQ({ ...q, maxPrice: e.target.value })}>
                <option value="">Any budget</option><option value="2500000">Under ₹25L</option><option value="5000000">Under ₹50L</option><option value="10000000">Under ₹1 Cr</option></select></div>
            <button className="btn lg">Search plots</button>
          </div>
        </form>

        {meta.data && <div className="hero-stats">
          <div><b>{meta.data.total}</b><span>Active listings</span></div>
          <div><b>₹{meta.data.avgPricePerSqYd.toLocaleString("en-IN")}</b><span>Avg per sq.yd</span></div>
          <div><b>{meta.data.villages.length}</b><span>Locations</span></div>
        </div>}
      </div></div>

      <section><div className="wrap">
        <div className="sec-head"><div><div className="kicker">Fresh on the market</div><h2>Latest plots</h2></div><Link className="more" to="/buy">Browse all →</Link></div>
        {latest.data ? <div className="grid">{latest.data.items.map((p) => <PlotCard key={p.id} plot={p} />)}</div> : <Loading error={latest.error} />}
      </div></section>

      <section className="alt"><div className="wrap">
        <div className="sec-head"><div><div className="kicker">Where to look</div><h2>Explore by location</h2></div></div>
        <div className="grid">{meta.data?.villages.map((v) => (
          <Link key={v.name} className="feat" to={`/locations/${encodeURIComponent(v.name)}`}>
            <div className="ico">📍</div>
            <h3>{v.name}</h3>
            <p className="muted">{v.count} plot{v.count === 1 ? "" : "s"} · avg ₹{v.avgPricePerSqYd.toLocaleString("en-IN")}/sq.yd</p>
          </Link>))}</div>
      </div></section>

      <section><div className="wrap">
        <div className="sec-head"><div><div className="kicker">Buy smarter</div><h2>Tools that save you time</h2></div></div>
        <div className="cards3">
          <Link className="feat" to="/plot-code"><div className="ico">🔎</div><h3>Plot code lookup</h3><p className="muted">Enter a plot code to see its location, area price context and nearby plots.</p></Link>
          <Link className="feat" to="/buy?view=map"><div className="ico">🗺️</div><h3>Map search</h3><p className="muted">Filter plots and search as you move around the map.</p></Link>
          <Link className="feat" to="/contact?topic=plot"><div className="ico">📝</div><h3>Buyer requirement</h3><p className="muted">Can't find the right plot? Tell us what you need and we'll match it.</p></Link>
          <Link className="feat" to="/tools"><div className="ico">🧮</div><h3>Buyer tools</h3><p className="muted">Convert gajam, cents and acres, and estimate stamp duty and EMI.</p></Link>
          <Link className="feat" to="/post"><div className="ico">🏷️</div><h3>Sell your plot</h3><p className="muted">Post your property free. Listings go live after a quick review.</p></Link>
        </div>
      </div></section>
    </>
  );
}
