import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import PlotCard from "../components/PlotCard";
import type { Meta, PlotPage } from "../types";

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
        <small>PLOTS • PROJECTS • VENTURES</small>
        <h1>Find your next plot with confidence</h1>
        <p>Search verified residential and commercial plots, explore them on the map, look up any plot code, and talk to us directly on WhatsApp.</p>
        <div className="chips" style={{ marginTop: 16 }}>
          <Link className="btn" style={{ background: "var(--accent)", color: "#2a1f00" }} to="/buy">Search plots</Link>
          <Link className="btn alt" style={{ color: "#fff", borderColor: "#fff" }} to="/post">Post property free</Link>
        </div>
      </div></div>

      <div className="wrap"><form className="panel float filters" onSubmit={search}>
        <div><label htmlFor="h-type">Property type</label>
          <select id="h-type" value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}>
            <option value="">Any</option><option>Residential</option><option>Commercial</option></select></div>
        <div><label htmlFor="h-vil">Location</label>
          <select id="h-vil" value={q.village} onChange={(e) => setQ({ ...q, village: e.target.value })}>
            <option value="">Any</option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
        <div><label htmlFor="h-price">Max price</label>
          <select id="h-price" value={q.maxPrice} onChange={(e) => setQ({ ...q, maxPrice: e.target.value })}>
            <option value="">Any</option><option value="2500000">Under ₹25L</option><option value="5000000">Under ₹50L</option><option value="10000000">Under ₹1 Cr</option></select></div>
        <button className="btn">Search</button>
      </form></div>

      <section><div className="wrap">
        <div className="meta"><h2>Latest plots</h2><Link to="/buy">Browse all →</Link></div>
        {latest.data ? <div className="grid">{latest.data.items.map((p) => <PlotCard key={p.id} plot={p} />)}</div> : <Loading error={latest.error} />}
      </div></section>

      <section className="alt"><div className="wrap">
        <h2>Explore by location</h2>
        <div className="chips">{meta.data?.villages.map((v) => (
          <Link key={v.name} className="chip" to={`/locations/${encodeURIComponent(v.name)}`}>{v.name} ({v.count})</Link>))}</div>
        {meta.data && <div className="stats" style={{ marginTop: 24 }}>
          <div><b>{meta.data.total}</b>Listings</div>
          <div><b>₹{meta.data.avgPricePerSqYd.toLocaleString("en-IN")}</b>Avg per sq.yd</div>
          <div><b>{meta.data.villages.length}</b>Locations</div></div>}
      </div></section>

      <section><div className="wrap">
        <h2>Smart tools</h2>
        <div className="cards3">
          <Link className="feat" to="/plot-code"><h3>Plot code lookup</h3><p className="muted">Enter a plot code to see its location, nearby plots and area price stats.</p></Link>
          <Link className="feat" to="/map"><h3>Map search</h3><p className="muted">Filter plots and search as you move the map.</p></Link>
          <Link className="feat" to="/requirement"><h3>Buyer requirement</h3><p className="muted">Can't find the right plot? Tell us what you need and we'll match it.</p></Link>
        </div>
      </div></section>
    </>
  );
}
