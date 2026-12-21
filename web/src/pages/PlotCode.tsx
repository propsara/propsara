import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, copyDate, errorText, useApcrdaStatus } from "../api";
import { useAuth } from "../auth";
import ApcrdaFacts from "../components/ApcrdaFacts";
import MapView from "../components/MapView";
import Snapshot from "../components/Snapshot";
import PlotCard from "../components/PlotCard";
import { APCRDA_LPS_APP, apcrdaViewerLink } from "../config";
import { convert, fmtNum } from "../units";
import { inr, type ApcrdaResult, type Plot } from "../types";

interface Listing {
  plot: Plot;
  village: { village: string; count: number; avgPricePerSqYd: number; minTotal: number; maxTotal: number };
  nearby: (Plot & { distanceKm: number })[];
}

const STATUS_ERR = new Set([503]);

export default function PlotCode() {
  const { user } = useAuth();
  const status = useApcrdaStatus();
  const apcrdaOn = status?.enabled ?? false;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [official, setOfficial] = useState<ApcrdaResult | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [choices, setChoices] = useState<{ code: string; village: string | null }[]>([]);

  async function run(c: string) {
    setChoices([]);
    // Only the last parts of a code (like 2955-7-C18)? Find the full code(s) first.
    if (apcrdaOn && c.trim().split("-").length < 5) {
      setBusy(true); setOfficial(null); setListing(null); setNotes([]);
      try {
        const { matches } = await api<{ matches: { code: string; village: string | null }[] }>("GET", `/apcrda/search?q=${encodeURIComponent(c.trim())}`);
        if (matches.length === 0) { setNotes(["No plot found ending with that code in APCRDA records."]); setBusy(false); return; }
        if (matches.length > 1) { setChoices(matches); setBusy(false); return; }
        setCode(matches[0].code); c = matches[0].code;
      } catch (x) { setNotes([errorText(x)]); setBusy(false); return; }
    }
    const q = encodeURIComponent(c.trim());
    setBusy(true); setOfficial(null); setListing(null); setNotes([]);
    const [o, l] = await Promise.allSettled([
      apcrdaOn ? api<ApcrdaResult>("GET", `/apcrda/${q}`) : Promise.reject(new Error("off")),
      api<Listing>("GET", `/plot-code/${q}`),
    ]);
    const msgs: string[] = [];
    if (o.status === "fulfilled") setOfficial(o.value);
    else if (apcrdaOn && !STATUS_ERR.has((o.reason as { status?: number }).status ?? 0)) msgs.push(`APCRDA records: ${errorText(o.reason)}`);
    if (l.status === "fulfilled") setListing(l.value);
    else if (o.status !== "fulfilled") msgs.push(apcrdaOn ? "" : errorText(l.reason));
    if (l.status === "rejected" && o.status === "fulfilled") msgs.push("This plot is not listed for sale on PropSara yet.");
    setNotes(msgs.filter(Boolean));
    setBusy(false);
  }
  // Arriving from a listing (?code=...) searches straight away, once we know whether APCRDA lookup is on.
  const [sp] = useSearchParams();
  const auto = useRef(false);
  useEffect(() => {
    const c = sp.get("code");
    if (c && !auto.current && status) { auto.current = true; setCode(c); void run(c); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp, status]);

  function lookup(e: FormEvent) { e.preventDefault(); void run(code); }
  const jump = (c: string) => { setCode(c); void run(c); window.scrollTo({ top: 0, behavior: "smooth" }); };

  const p = official?.plot;
  return (
    <section><div className="wrap">
      <div className="narrow">
        <h1>Plot code lookup</h1>
        <p className="muted">Enter an LPS plot code (for example <code>13-535-2974-11-C18</code>, or just the last parts like <code>2974-11-C18</code>) to see its official details{apcrdaOn ? " from our copy of APCRDA's LPS records" : ""}, price context and nearby plots.</p>
        <form className="stack" onSubmit={lookup}>
          <div><label htmlFor="pc">Plot code</label><input id="pc" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={40} placeholder="13-535-2974-11-C18 or 2974-11-C18" autoCapitalize="characters" /></div>
          <button className="btn" disabled={busy}>{busy ? "Searching…" : "Search"}</button>
        </form>
        {notes.map((n) => <div key={n} className="alert" style={{ marginTop: 16 }}>{n}</div>)}
        {choices.length > 0 && <div className="panel" style={{ marginTop: 16 }}>
          <p>{choices.length} plots end with that code. Pick yours:</p>
          <ul className="plain">{choices.map((m) => <li key={m.code}><button className="link" onClick={() => jump(m.code)}>{m.code}</button>{m.village ? ` · ${m.village}` : ""}</li>)}</ul>
        </div>}
      </div>

      {p && (
        <div style={{ marginTop: 24 }}>
          <div className="two">
            <div className="panel">
              <span className="pill approved">From APCRDA records</span>
              <h2 style={{ marginTop: 8 }}>{p.plotCode}</h2>
              <dl className="kv">
                <dt>Village</dt><dd>{p.village ?? "—"}</dd>
                {p.codeOld && <><dt>Earlier plot code</dt><dd>{p.codeOld}</dd></>}
                <dt>Plot number</dt><dd>{p.plotNo ?? "—"}{p.category ? ` · category ${p.category}` : ""}</dd>
                <dt>Township · sector · colony · block</dt><dd>{[p.township, p.sector, p.colony, p.block].map((x) => x ?? "—").join(" · ")}</dd>
                <dt>Allotted extent</dt><dd>{p.allottedSqYd != null ? `${fmtNum(p.allottedSqYd)} sq.yd` : "—"}</dd>
                {p.allottedSqYd != null && <><dt>In other units</dt><dd>{fmtNum(convert(p.allottedSqYd, "sqyd", "sqft"))} sq.ft · {fmtNum(convert(p.allottedSqYd, "sqyd", "cent"))} cents</dd></>}
                <dt>Dimensions</dt><dd>{p.lengthFt != null && p.widthFt != null ? `${p.lengthFt} ft × ${p.widthFt} ft (approx.)` : "—"}</dd>
              </dl>
              <h3 style={{ marginTop: 16 }}>Boundaries (neighbours)</h3>
              <dl className="kv">
                {(["north", "east", "south", "west"] as const).map((d) => {
                  const v = p.neighbours[d];
                  const isPlot = !!v && /^[0-9A-Z-]{8,}$/i.test(v) && /\d/.test(v);
                  return (<><dt key={d + "t"} style={{ textTransform: "capitalize" }}>{d}</dt>
                    <dd key={d + "d"}>{v ? (isPlot ? <button className="link" onClick={() => jump(v)}>{v}</button> : v) : "—"}</dd></>);
                })}
              </dl>
              <ApcrdaFacts plot={p} />
              <div className="hint">
                {p.center && <a className="btn alt sm" href={apcrdaViewerLink(p.center.lat, p.center.lng)} target="_blank" rel="noopener noreferrer">Open in APCRDA interactive map</a>}
                {p.mapsLink && <a className="btn alt sm" href={p.mapsLink} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>}
              </div>
              <p className="muted" style={{ marginTop: 12 }}>Source: PropSara's copy of APCRDA's LPS records (<a href={APCRDA_LPS_APP} target="_blank" rel="noopener noreferrer">GIS @ Amaravati</a>), made {copyDate(official?.fetchedAt)}. Indicative only and may not be current. Always confirm the plot, its allottee and its status with APCRDA and a local advocate before you pay.</p>
            </div>
            <div style={{ display: "grid", gap: 16 }}>
              <Snapshot plot={p} copiedAt={official?.fetchedAt} />
              {p.boundary.length > 2 ? <MapView plots={[]} polygon={p.boundary} height={360} fit={false} />
                : <div className="panel muted">No boundary available for this plot.</div>}
            </div>
          </div>
        </div>
      )}

      {p && !listing && !busy && (
        <div className="panel" style={{ marginTop: 24, display: "flex", gap: 16, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <div><b>This plot is not listed for sale on PropSara yet.</b>
            <div className="muted">Own it or selling it for someone? We fill in the details from APCRDA, you add the price.</div></div>
          {user
            ? <Link className="btn" to={`/post?code=${encodeURIComponent(p.plotCode)}`}>List this plot</Link>
            : <Link className="btn" to="/login" state={{ from: `/post?code=${encodeURIComponent(p.plotCode)}` }}>Sign in to list this plot</Link>}
        </div>
      )}

      {listing && (
        <div style={{ marginTop: 24 }}>
          <div className="two">
            <div className="panel">
              <span className="pill">Listed on PropSara</span>
              <h2 style={{ marginTop: 8 }}>{listing.plot.title}</h2>
              <dl className="kv">
                <dt>Plot code</dt><dd>{listing.plot.plotCode}</dd>
                <dt>Location</dt><dd>{listing.plot.village}{listing.plot.landmark ? ` · ${listing.plot.landmark}` : ""}</dd>
                <dt>Area</dt><dd>{listing.plot.sizeSqYd} sq.yd · {listing.plot.facing} facing</dd>
                <dt>Price</dt><dd>{inr(listing.plot.totalPrice)} (₹{listing.plot.pricePerSqYd.toLocaleString("en-IN")}/sq.yd)</dd>
                {p?.allottedSqYd != null && p.allottedSqYd !== listing.plot.sizeSqYd && <><dt>Size check</dt><dd>Listing says {listing.plot.sizeSqYd} sq.yd but APCRDA records {fmtNum(p.allottedSqYd)} sq.yd. Ask the seller to explain.</dd></>}
              </dl>
              <p><Link className="btn" to={`/plots/${listing.plot.id}`}>View listing</Link></p>
            </div>
            <div className="panel">
              <h3>{listing.village.village} price context</h3>
              <dl className="kv">
                <dt>Listings</dt><dd>{listing.village.count}</dd>
                <dt>Average</dt><dd>₹{listing.village.avgPricePerSqYd.toLocaleString("en-IN")}/sq.yd</dd>
                <dt>Range</dt><dd>{inr(listing.village.minTotal)} – {inr(listing.village.maxTotal)}</dd>
                <dt>This plot vs avg</dt><dd>{Math.round((listing.plot.pricePerSqYd / listing.village.avgPricePerSqYd - 1) * 100)}%</dd>
              </dl>
            </div>
          </div>
          {listing.nearby.length > 0 && (<>
            <h2 style={{ marginTop: 24 }}>Nearby plots for sale</h2>
            <div className="grid">{listing.nearby.map((n) => <PlotCard key={n.id} plot={n} distanceKm={n.distanceKm} />)}</div>
          </>)}
        </div>
      )}
    </div></section>
  );
}
