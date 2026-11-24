import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useGet } from "../api";
import { Loading, Pager, PlotGrid } from "../components/bits";
import { inr, type PlotPage } from "../types";

interface Stats { village: string; count: number; avgPricePerSqYd: number; minTotal: number; maxTotal: number; newLast30Days: number }
const BUDGETS = [[4e6, "Up to ₹40 Lac"], [5e6, "Up to ₹50 Lac"], [7.5e6, "Up to ₹75 Lac"], [1e7, "Up to ₹1 Cr"]] as const;

export default function Location() {
  const { village = "" } = useParams();
  const [budget, setBudget] = useState(0);
  const [page, setPage] = useState(1);
  const stats = useGet<Stats>(`/villages/${encodeURIComponent(village)}`);
  const list = useGet<PlotPage>(`/plots?village=${encodeURIComponent(village)}&limit=12&page=${page}${budget ? `&maxPrice=${budget}` : ""}`);

  return (
    <section><div className="wrap">
      <div className="crumbs"><Link to="/">Home</Link> / <Link to="/search">Plots</Link> / {village}</div>
      <h1>Plots in {village}</h1>
      {stats.data ? (
        <div className="stats" style={{ marginBottom: 20 }}>
          <div><b>{stats.data.count}</b>Listings</div>
          <div><b>₹{stats.data.avgPricePerSqYd.toLocaleString("en-IN")}</b>Avg per sq.yd</div>
          <div><b>{inr(stats.data.minTotal)}</b>Lowest price</div>
          <div><b>{inr(stats.data.maxTotal)}</b>Highest price</div>
          <div><b>{stats.data.newLast30Days}</b>New (30 days)</div>
        </div>
      ) : <Loading error={stats.error} />}
      <h2>Set your budget</h2>
      <div className="chips" style={{ marginBottom: 20 }}>
        <button className={"chip" + (!budget ? " on" : "")} onClick={() => { setBudget(0); setPage(1); }}>Any</button>
        {BUDGETS.map(([v, l]) => <button key={v} className={"chip" + (budget === v ? " on" : "")} onClick={() => { setBudget(v); setPage(1); }}>{l}</button>)}
      </div>
      {list.data ? (<><PlotGrid data={list.data} /><Pager page={list.data.page} total={list.data.total} limit={list.data.limit} onPage={setPage} /></>) : <Loading error={list.error} />}
    </div></section>
  );
}
