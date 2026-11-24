import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, apiUrl, errorText, photoUrl, useApcrdaEnabled, useGet } from "../api";
import ApcrdaFacts from "../components/ApcrdaFacts";
import Snapshot from "../components/Snapshot";
import { useAuth } from "../auth";
import { LeadForm, Loading } from "../components/bits";
import Share from "../components/Share";
import Icon from "../components/Icon";
import PosterInfo from "../components/PosterInfo";
import MapView from "../components/MapView";
import PlotArt from "../components/PlotArt";
import PlotCard from "../components/PlotCard";
import { SizeUnits, Trust } from "../components/Trust";
import { PriceCheck, PriceHistory, DropTag } from "../components/Pricing";
import { SITE, apcrdaViewerLink, waLink } from "../config";
import { ACCOUNT_LABEL, DOC_KEYS, DOC_LABELS, fmtPhone, inr, type ApcrdaResult, type DocKey, type Plot } from "../types";

type Slide = { src: string; label: string; isPlan: boolean };

/** Redfin-style photo mosaic: one big picture and up to four small ones. Clicking opens a full-screen viewer. */
function Gallery({ plot }: { plot: Plot }) {
  const photos = plot.photoIds ?? [];
  const apcrdaOn = useApcrdaEnabled();
  const [planFailed, setPlanFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const hidden = !!plot.plotCodeHidden;
  const planOk = apcrdaOn && !planFailed && (hidden || /^[0-9A-Za-z-]{6,30}$/.test(plot.plotCode));
  const plan = (zoom: string, label: string): Slide => ({ src: apiUrl(`/api/apcrda/${encodeURIComponent(plot.plotCode)}/snapshot?zoom=${zoom}`), label, isPlan: true });
  // Private plot number: only the wide-area view, fetched by listing number. No close-up, and the number never reaches the browser.
  const slides: Slide[] = [
    ...(planOk ? (hidden ? [{ src: apiUrl(`/api/apcrda/plot/${plot.id}/snapshot?zoom=far`), label: "Wider area", isPlan: true }]
      : [plan("medium", "Plan view"), plan("near", "Plot close-up"), plan("far", "Wider area")]) : []),
    ...photos.map((id, n) => ({ src: photoUrl(id), label: `Photo ${n + 1}`, isPlan: false })),
  ];
  // Seller photos lead when there are any; the plan view is the first picture otherwise.
  const ordered = photos.length ? [...slides.filter((x) => !x.isPlan), ...slides.filter((x) => x.isPlan)] : slides;

  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : (i + 1) % ordered.length));
      if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : (i - 1 + ordered.length) % ordered.length));
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, ordered.length]);

  const tile = (sl: Slide, n: number, extra = "") => (
    <button key={sl.src} type="button" className={"tile " + extra} onClick={() => setOpen(n)} aria-label={`Open ${sl.label}`}>
      <img src={sl.src} alt={sl.isPlan ? `APCRDA ${sl.label.toLowerCase()} for plot ${plot.plotCode}` : plot.title} onError={() => { if (sl.isPlan) setPlanFailed(true); }} />
      {sl.isPlan && n === 0 && <span className="ring" aria-hidden="true" />}
    </button>
  );
  const shown = ordered.slice(0, 5);
  return (
    <div className="mosaic-wrap">
      {ordered.length === 0
        ? <div className="mosaic" data-n="1"><div className="tile"><PlotArt id={plot.id} /></div></div>
        : <div className="mosaic" data-n={shown.length}>{shown.map((sl, n) => tile(sl, n, n === 0 ? "big" : ""))}</div>}
      {ordered.length > 1 && <button type="button" className="all-photos" onClick={() => setOpen(0)}><Icon name="images" size={16} /> {ordered.length} pictures</button>}
      {ordered[0]?.isPlan && <span className="mosaic-note">First pictures are from APCRDA GIS. The ring marks the plot.</span>}
      {open !== null && ordered[open] && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label="Pictures" onClick={() => setOpen(null)}>
          <button type="button" className="lb-close" aria-label="Close" onClick={() => setOpen(null)}>✕</button>
          {ordered.length > 1 && <button type="button" className="lb-nav prev" aria-label="Previous" onClick={(e) => { e.stopPropagation(); setOpen((open - 1 + ordered.length) % ordered.length); }}>‹</button>}
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={ordered[open].src} alt={ordered[open].label} />
            <figcaption>{ordered[open].label} · {open + 1} of {ordered.length}</figcaption>
          </figure>
          {ordered.length > 1 && <button type="button" className="lb-nav next" aria-label="Next" onClick={(e) => { e.stopPropagation(); setOpen((open + 1) % ordered.length); }}>›</button>}
        </div>)}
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
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data: p, error, reload } = useGet<Plot>(`/plots/${id}`);
  const apcrdaStatus = useGet<{ enabled: boolean }>("/apcrda/status");
  const official = useGet<ApcrdaResult>(apcrdaStatus.data?.enabled && p?.plotCode ? `/apcrda/${encodeURIComponent(p.plotCode)}` : null);
  const near = useGet<(Plot & { distanceKm: number })[]>(p?.status === "approved" ? `/plots/${id}/nearby` : null);

  if (!p) return <div className="wrap" style={{ padding: 32 }}><Loading error={error} /></div>;
  const code = p.plotCode || `#${p.id}`;
  const costQs = `price=${Math.round(p.totalPrice)}`;
  // Rough monthly instalment: 80% loan, 20 years, 9% a year. A guide only; the Tools page lets people change every number.
  const emi = (() => { const r = 0.09 / 12, n = 240, loan = p.totalPrice * 0.8; return Math.round((loan * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1)); })();
  const shareText = `${p.title} in ${p.village}: ${inr(p.totalPrice)} (₹${p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd, ${p.sizeSqYd} sq.yd, ${p.facing} facing) on SaraProps`;
  const live = p.status === "approved" && p.availability === "active";
  const sold = p.availability === "sold";

  return (
    <div className="detail">
      <nav className="subnav" aria-label="On this page"><div className="subnav-in">
        <button type="button" className="tool back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/search"))}><Icon name="back" size={17} /> Back</button>
        <a href="#overview" className="on">Overview</a>
        <a href="#details">Plot details</a>
        <a href="#price">Price</a>
        {official.data && <a href="#official">APCRDA record</a>}
        {p.lat != null && p.lng != null && <a href="#location">Location</a>}
        <span className="spacer" />
        <Share title={p.title} text={shareText} />
      </div></nav>

      <div className="wrap">
        {sold && <div className="alert" role="status" style={{ margin: "12px 0" }}><b>This plot has been sold.</b> It is no longer available. <Link to="/search">See similar plots</Link></div>}
        {!live && !sold && <div className="alert" style={{ margin: "12px 0" }}>This listing is <b>{p.availability === "inactive" ? "inactive" : p.status}</b> and only visible to you.</div>}
        <Gallery plot={p} />

        <div className="dgrid">
          <div className="dmain">
            <div className="dcard" id="overview">
              <div className="mapthumb-row">
                <div>
                  <div className="forsale"><i aria-hidden="true" /> {live ? "For sale" : sold ? "Sold" : p.availability === "inactive" ? "Inactive" : p.status}</div>
                  <div className="priceline"><span className="bigprice">{inr(p.totalPrice)}</span><DropTag p={p} />
                    <Link className="est" to={`/tools?tab=emi&${costQs}`}>Est. ₹{emi.toLocaleString("en-IN")}/mo</Link></div>
                  <div className="facts"><b>{p.sizeSqYd}</b> sq.yd <i>•</i> <b>{p.facing}</b> facing <i>•</i> {p.type}</div>
                  <div className="muted">₹{p.pricePerSqYd.toLocaleString("en-IN")} / sq.yd · {p.village}{p.landmark ? `, ${p.landmark}` : ""}</div>
                  <SizeUnits sqYd={p.sizeSqYd} />
                </div>
              </div>
            </div>

            <div className="dcard">
              <h2>About this plot</h2>
              <p style={{ whiteSpace: "pre-line" }}>{p.description || `${p.type} plot of ${p.sizeSqYd} sq.yd, ${p.facing} facing, in ${p.village}.`}</p>
              <div className="hint">
                <Link className="btn alt sm" to={`/tools?tab=stamp&${costQs}`}>Stamp duty estimate</Link>
                <Link className="btn alt sm" to={`/tools?tab=emi&${costQs}`}>Loan EMI</Link>
                <Link className="btn alt sm" to={`/tools?tab=units&size=${p.sizeSqYd}`}>Convert units</Link>
              </div>
            </div>

            <div className="dcard" id="details">
              <h2>Plot details</h2>
              <dl className="kv">
                <dt>Plot code</dt><dd>{p.plotCodeHidden ? "Private. Ask us for it." : p.plotCode || "—"}{p.hidePlotCode && !p.plotCodeHidden ? " (hidden from buyers)" : ""}</dd>
                <dt>Type</dt><dd>{p.type}</dd>
                <dt>Area</dt><dd>{p.sizeSqYd} sq.yd</dd>
                <dt>Facing</dt><dd>{p.facing}</dd>
                <dt>Village</dt><dd><Link to={`/locations/${encodeURIComponent(p.village)}`}>{p.village}</Link></dd>
                <dt>Price per sq.yd</dt><dd>₹{p.pricePerSqYd.toLocaleString("en-IN")}</dd>
                <dt>Total value</dt><dd>{inr(p.totalPrice)}</dd>
                <dt>Posted</dt><dd>{new Date(p.createdAt).toLocaleDateString()}</dd>
              </dl>
            </div>

            <div className="dcard" id="price">
              <h2>Price</h2>
              <PriceCheck plot={p} />
              <PriceHistory history={p.priceHistory ?? []} />
            </div>

            <div className="dcard"><Trust plot={p} /></div>

            {official.data && (() => {
              const o = official.data.plot;
              const warns = [
                o.allottedSqYd != null && Math.round(o.allottedSqYd) !== p.sizeSqYd ? `The seller lists ${p.sizeSqYd} sq.yd but APCRDA records ${Math.round(o.allottedSqYd)} sq.yd.` : "",
                o.suggestedFacing && o.suggestedFacing !== p.facing ? `The seller lists ${p.facing} facing but the road side suggests ${o.suggestedFacing}.` : "",
              ].filter(Boolean);
              return (
                <div className="dcard" id="official">
                  <span className="pill approved">APCRDA record found</span>
                  <h2 style={{ marginTop: 8 }}>Official plan view</h2>
                  {warns.map((w) => <div key={w} className="alert" style={{ marginBottom: 8 }}>{w} Ask the seller to explain before you pay.</div>)}
                  <Snapshot plot={o} />
                  <ApcrdaFacts plot={o} />
                  <p className="muted" style={{ marginTop: 12 }}>This shows the plot code exists in APCRDA's records. It does not prove who owns it. <Link to={`/plot-code?code=${encodeURIComponent(o.plotCode)}`}>Full APCRDA details</Link></p>
                </div>);
            })()}

            {user?.role === "admin" && p.poster !== undefined && (
              <div className="dcard">
                <h2>Posted by <span className="pill pending" style={{ fontSize: ".7rem", verticalAlign: "middle" }}>admin only</span></h2>
                <p className="muted">Call or message the poster to confirm the listing, then tick what you checked below.</p>
                <PosterInfo poster={p.poster} plot={p} onChanged={reload} />
              </div>)}
            {user?.role === "admin" && <VerifyPanel key={p.id + String(p.verifiedOwner) + p.verifiedApproval} plot={p} onSaved={reload} />}

            {p.lat != null && p.lng != null && (
              <div className="dcard" id="location">
                <h2>Location</h2>
                <MapView plots={[p]} height={320} />
                <p className="muted">Map pin is indicative. Contact us for the exact boundary.</p>
                <a className="btn alt sm" href={apcrdaViewerLink(p.lat, p.lng)} target="_blank" rel="noopener noreferrer">Open in APCRDA interactive map</a>
              </div>)}
          </div>

          <aside className="dside">
            {!sold && <div className="dcard">
              {(() => {
                const c = p.contact;
                const name = c ? c.name : SITE.seller;
                const phone = c ? `+${c.phone}` : SITE.phone;
                const wa = c ? `https://wa.me/${c.phone}?text=${encodeURIComponent(`Hi ${c.name}, I'm interested in your plot ${code} (${p.title}, ${p.village}) on SaraProps.`)}` : waLink(`Hi SaraProps, I'm interested in plot ${code} (${p.title}, ${p.village}).`);
                return (<>
                  <div className="contact-who">
                    <span className="ci"><Icon name="user" size={20} /></span>
                    <div>
                      <b>{name}</b>
                      <div className="muted">
                        {c ? <>{ACCOUNT_LABEL[c.accountType]} · <span className="ok-text">✔ Verified phone</span></> : <>Seller · <a href={`mailto:${SITE.email}`}>{SITE.email}</a></>}
                      </div>
                    </div>
                  </div>
                  <a className="btn wa lg" style={{ width: "100%" }} target="_blank" rel="noopener noreferrer" href={wa}><Icon name="whatsapp" size={18} /> Chat on WhatsApp</a>
                  <a className="btn alt lg" style={{ width: "100%", marginTop: 10 }} href={`tel:${phone}`}><Icon name="phone" size={18} /> Call {c ? fmtPhone(c.phone) : "now"}</a>
                </>);
              })()}
            </div>}
            {live && (
              <div className="dcard">
                <h3>Send an enquiry</h3>
                <LeadForm path="/enquiries" plotId={p.id} submitLabel="Send enquiry" extra={(g) => ({ message: g("message") })}>
                  <div><label htmlFor="pd-msg">Message</label><textarea id="pd-msg" name="message" rows={3} maxLength={1000} /></div>
                </LeadForm>
              </div>)}
          </aside>
        </div>

        {near.data && near.data.length > 0 && (<>
          <h2 style={{ marginTop: 32 }}>Nearby plots</h2>
          <div className="grid">{near.data.map((n) => <PlotCard key={n.id} plot={n} distanceKm={n.distanceKm} />)}</div>
        </>)}
      </div>
    </div>
  );
}
