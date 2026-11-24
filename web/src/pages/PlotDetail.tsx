import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, apiUrl, errorText, photoUrl, useApcrdaEnabled, useGet } from "../api";
import ApcrdaFacts from "../components/ApcrdaFacts";
import Snapshot from "../components/Snapshot";
import { useAuth } from "../auth";
import { LeadForm, Loading } from "../components/bits";
import MapView from "../components/MapView";
import PlotArt from "../components/PlotArt";
import PlotCard from "../components/PlotCard";
import { SizeUnits, Trust } from "../components/Trust";
import { PriceCheck, PriceHistory, DropTag } from "../components/Pricing";
import { SITE, apcrdaViewerLink, waLink } from "../config";
import { DOC_KEYS, DOC_LABELS, inr, type ApcrdaResult, type DocKey, type Plot } from "../types";

function Gallery({ plot }: { plot: Plot }) {
  const photos = plot.photoIds ?? [];
  const apcrdaOn = useApcrdaEnabled();
  const [planFailed, setPlanFailed] = useState(false);
  const [i, setI] = useState(0);
  // First slide: APCRDA's medium plan view (when the plot has a code APCRDA knows), then the seller's photos.
  const plan = apcrdaOn && !planFailed && /^[0-9A-Za-z-]{6,30}$/.test(plot.plotCode)
    ? apiUrl(`/api/apcrda/${encodeURIComponent(plot.plotCode)}/snapshot?zoom=medium`) : null;
  const slides = [...(plan ? [{ src: plan, isPlan: true }] : []), ...photos.map((id) => ({ src: photoUrl(id), isPlan: false }))];
  const cur = slides[Math.min(i, slides.length - 1)];
  return (
    <div className="gallery" style={{ marginBottom: 16 }}>
      <div className="main">
        {cur ? (<>
          <img src={cur.src} alt={cur.isPlan ? `APCRDA plan view around plot ${plot.plotCode}` : plot.title} onError={() => { if (cur.isPlan) { setPlanFailed(true); setI(0); } }} />
          {cur.isPlan && <span className="ring" aria-hidden="true" />}
        </>) : <PlotArt id={plot.id} />}
      </div>
      {slides.length > 1 && (
        <div className="thumbs">{slides.map((sl, n) => (
          <button key={sl.src} type="button" className={n === i ? "on" : ""} aria-label={sl.isPlan ? "APCRDA plan view" : `Photo ${n}`} onClick={() => setI(n)}>
            <img src={sl.src} alt="" />{sl.isPlan && <span className="ring" aria-hidden="true" />}
          </button>))}
        </div>)}
      {cur?.isPlan && <p className="muted" style={{ marginTop: 6 }}>Plan view from APCRDA GIS, about 1.5 km across. The ring marks the plot. Open the full APCRDA record below to switch between close, medium and wide.</p>}
    </div>
  );
}

/** Admin-only: record what SaraProps has actually checked. */
function VerifyPanel({ plot, onSaved }: { plot: Plot; onSaved: () => void }) {
  const [owner, setOwner] = useState(plot.verifiedOwner);
  const [approval, setApproval] = useState(plot.verifiedApproval);
  const [docs, setDocs] = useState<Partial<Record<DocKey, boolean>>>(plot.verifiedDocs);
  const [msg, setMsg] = useState("");
  const apcrdaOn = useApcrdaEnabled();
  const [refreshing, setRefreshing] = useState(false);
  async function refreshApcrda() {
    setRefreshing(true); setMsg("");
    try { await api("POST", `/admin/plots/${plot.id}/apcrda-refresh`); setMsg("APCRDA data refreshed"); onSaved(); }
    catch (e) { setMsg(errorText(e)); }
    setRefreshing(false);
  }
  async function save() {
    try {
      await api("PATCH", `/admin/plots/${plot.id}/verification`, { verifiedOwner: owner, verifiedApproval: approval, verifiedDocs: docs });
      setMsg("Saved"); onSaved();
    } catch (e) { setMsg(errorText(e)); }
  }
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <h3>Admin: verification</h3>
      <p className="muted">Tick only what you have personally checked. Buyers see these as "Verified".</p>
      <label className="checkrow"><input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} /> Owner verified</label>
      <label className="checkrow"><input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} /> Approval verified ({plot.approvalAuthority || "none declared"}{plot.approvalNumber ? ` ${plot.approvalNumber}` : ""})</label>
      {DOC_KEYS.map((k) => (
        <label key={k} className="checkrow"><input type="checkbox" checked={!!docs[k]} onChange={(e) => setDocs({ ...docs, [k]: e.target.checked })} /> {DOC_LABELS[k]} verified</label>))}
      <div className="hint">
        <button className="btn sm" onClick={save}>Save verification</button>
        {apcrdaOn && plot.plotCode && <button className="btn alt sm" onClick={refreshApcrda} disabled={refreshing}>{refreshing ? "Refreshing…" : "Refresh APCRDA data"}</button>}
        {msg && <span className="muted">{msg}</span>}
      </div>
    </div>
  );
}

export default function PlotDetail() {
  const { id } = useParams();
  const { user, favs, toggleFav } = useAuth();
  const navigate = useNavigate();
  const { data: p, error, reload } = useGet<Plot>(`/plots/${id}`);
  const apcrdaStatus = useGet<{ enabled: boolean }>("/apcrda/status");
  const official = useGet<ApcrdaResult>(apcrdaStatus.data?.enabled && p?.plotCode ? `/apcrda/${encodeURIComponent(p.plotCode)}` : null);
  const near = useGet<(Plot & { distanceKm: number })[]>(p?.status === "approved" ? `/plots/${id}/nearby` : null);

  if (!p) return <div className="wrap" style={{ padding: 32 }}><Loading error={error} /></div>;
  const fav = favs.has(p.id);
  const code = p.plotCode || `#${p.id}`;
  const costQs = `price=${Math.round(p.totalPrice)}`;

  return (
    <section><div className="wrap">
      <div className="crumbs"><Link to="/">Home</Link> / <Link to="/buy">Plots</Link> / <Link to={`/locations/${encodeURIComponent(p.village)}`}>{p.village}</Link> / {code}</div>
      {p.status !== "approved" && <div className="alert" style={{ marginBottom: 12 }}>This listing is <b>{p.status}</b> and only visible to you.</div>}
      <div className="two">
        <div>
          <Gallery plot={p} />
          <h1>{p.title}</h1>
          <p className="muted">{p.type} plot · {p.facing} facing · {p.village}{p.landmark ? ` · ${p.landmark}` : ""}</p>
          <div className="panel" style={{ marginBottom: 16 }}>
            <dl className="kv">
              <dt>Plot code</dt><dd>{p.plotCode || "—"}</dd>
              <dt>Area</dt><dd>{p.sizeSqYd} sq.yd</dd>
              <dt>Price per sq.yd</dt><dd>₹{p.pricePerSqYd.toLocaleString("en-IN")}</dd>
              <dt>Total value</dt><dd>{inr(p.totalPrice)}</dd>
              <dt>Facing</dt><dd>{p.facing}</dd>
              <dt>Posted</dt><dd>{new Date(p.createdAt).toLocaleDateString()}</dd>
            </dl>
            <SizeUnits sqYd={p.sizeSqYd} />
            <div className="hint">
              <Link className="btn alt sm" to={`/tools?tab=stamp&${costQs}`}>Stamp duty estimate</Link>
              <Link className="btn alt sm" to={`/tools?tab=emi&${costQs}`}>Loan EMI</Link>
              <Link className="btn alt sm" to={`/tools?tab=units&size=${p.sizeSqYd}`}>Convert units</Link>
            </div>
          </div>
          <PriceCheck plot={p} />
          <PriceHistory history={p.priceHistory ?? []} />
          {p.description && <p>{p.description}</p>}
          <Trust plot={p} />
          {official.data && (() => {
            const o = official.data.plot;
            const warns = [
              o.allottedSqYd != null && Math.round(o.allottedSqYd) !== p.sizeSqYd ? `The seller lists ${p.sizeSqYd} sq.yd but APCRDA records ${Math.round(o.allottedSqYd)} sq.yd.` : "",
              o.suggestedFacing && o.suggestedFacing !== p.facing ? `The seller lists ${p.facing} facing but the road side suggests ${o.suggestedFacing}.` : "",
            ].filter(Boolean);
            return (
              <div className="panel" style={{ marginTop: 16 }}>
                <span className="pill approved">APCRDA record found</span>
                <h3 style={{ marginTop: 8 }}>Official plan view</h3>
                {warns.map((w) => <div key={w} className="alert" style={{ marginBottom: 8 }}>{w} Ask the seller to explain before you pay.</div>)}
                <Snapshot plot={o} />
                <ApcrdaFacts plot={o} />
                <p className="muted" style={{ marginTop: 12 }}>This shows the plot code exists in APCRDA's records. It does not prove who owns it. <Link to={`/plot-code?code=${encodeURIComponent(o.plotCode)}`}>Full APCRDA details</Link></p>
              </div>);
          })()}
          {user?.role === "admin" && <VerifyPanel key={p.id + String(p.verifiedOwner) + p.verifiedApproval} plot={p} onSaved={reload} />}
          {p.lat != null && p.lng != null && (<>
            <h2 style={{ marginTop: 24 }}>Location</h2>
            <MapView plots={[p]} height={300} />
            <p className="muted">Map pin is indicative. Contact us for the exact boundary.</p>
            <a className="btn alt sm" href={apcrdaViewerLink(p.lat, p.lng)} target="_blank" rel="noopener noreferrer">Open in APCRDA interactive map</a>
          </>)}
        </div>
        <aside className="panel">
          <div className="priceline"><span className="price">{inr(p.totalPrice)}</span><DropTag p={p} /></div>
          <div className="muted" style={{ marginBottom: 12 }}>₹{p.pricePerSqYd.toLocaleString("en-IN")} / sq.yd</div>
          <div className="actions" style={{ marginBottom: 12 }}>
            <a className="btn alt" href={`tel:${SITE.phone}`}>Call now</a>
            <a className="btn wa" target="_blank" rel="noopener noreferrer" href={waLink(`Hi SaraProps, I'm interested in plot ${code} (${p.title}, ${p.village}).`)}>WhatsApp</a>
          </div>
          <button className="btn alt" style={{ width: "100%", marginBottom: 16 }}
            onClick={() => (user ? toggleFav(p.id).catch(() => {}) : navigate("/login", { state: { from: `/plots/${p.id}` } }))}>
            {fav ? "♥ Saved to favorites" : "♡ Save to favorites"}</button>
          {p.status === "approved" && (<>
            <h3>Ask about this plot</h3>
            <LeadForm path="/enquiries" plotId={p.id} submitLabel="Send enquiry" extra={(g) => ({ message: g("message") })}>
              <div><label htmlFor="pd-msg">Message</label><textarea id="pd-msg" name="message" rows={3} maxLength={1000} /></div>
            </LeadForm>
            <p className="muted"><Link to="/contact?topic=plot">Submit a buyer requirement</Link></p>
          </>)}
        </aside>
      </div>
      {near.data && near.data.length > 0 && (<>
        <h2 style={{ marginTop: 32 }}>Nearby plots</h2>
        <div className="grid">{near.data.map((n) => <PlotCard key={n.id} plot={n} distanceKm={n.distanceKm} />)}</div>
      </>)}
    </div></section>
  );
}
