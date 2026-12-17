import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, copyDate, errorText, photoUrl, useApcrdaEnabled, useApcrdaPicture, useGet } from "../api";
import ApcrdaFacts from "../components/ApcrdaFacts";
import Snapshot from "../components/Snapshot";
import { useAuth } from "../auth";
import { LeadForm, Loading } from "../components/bits";
import Share from "../components/Share";
import Icon from "../components/Icon";
import PosterInfo from "../components/PosterInfo";
import NearbyPlaces from "../components/NearbyPlaces";
import MapView from "../components/MapView";
import PlotArt from "../components/PlotArt";
import PlotCard from "../components/PlotCard";
import { SizeUnits, Trust } from "../components/Trust";
import { PriceCheck, PriceHistory, DropTag } from "../components/Pricing";
import { APCRDA_LPS_APP, SITE, apcrdaViewerLink, waLink } from "../config";
import VerifyOfficially from "../components/VerifyOfficially";
import { ACCOUNT_LABEL, DOC_KEYS, DOC_LABELS, fmtPhone, inr, type ApcrdaResult, type DocKey, type Plot } from "../types";
import { T } from "../i18n";

type Slide = { src: string; label: string; isPlan: boolean };

/** Redfin-style photo mosaic: one big picture and up to four small ones. Clicking opens a full-screen viewer. */
function Gallery({ plot }: { plot: Plot }) {
  const photos = plot.photoIds ?? [];
  const pic = useApcrdaPicture();
  const [planFailed, setPlanFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const hidden = !!plot.plotCodeHidden;
  const planOk = !!pic && !planFailed && (hidden || /^[0-9A-Za-z-]{6,30}$/.test(plot.plotCode));
  const plan = (zoom: string, label: string): Slide => ({ src: pic!(`/api/apcrda/${encodeURIComponent(plot.plotCode)}/snapshot?zoom=${zoom}`), label, isPlan: true });
  // Private plot number: only the wide-area view, fetched by listing number. No close-up, and the number never reaches the browser.
  const slides: Slide[] = [
    ...(planOk ? (hidden ? [{ src: pic!(`/api/apcrda/plot/${plot.id}/snapshot?zoom=far`), label: "Wider area", isPlan: true }]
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
      {ordered[0]?.isPlan && <span className="mosaic-note">First pictures are drawn by PropSara from APCRDA's LPS records. The ring marks the plot.</span>}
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

/** Admin-only: record what PropSara has actually checked. */
function VerifyPanel({ plot, onSaved }: { plot: Plot; onSaved: () => void }) {
  const [owner, setOwner] = useState(plot.verifiedOwner);
  const [approval, setApproval] = useState(plot.verifiedApproval);
  const [docs, setDocs] = useState<Partial<Record<DocKey, boolean>>>(plot.verifiedDocs);
  const [msg, setMsg] = useState("");
  const apcrdaOn = useApcrdaEnabled();
  const [refreshing, setRefreshing] = useState(false);
  async function refreshApcrda() {
    setRefreshing(true); setMsg("");
    try { await api("POST", `/admin/plots/${plot.id}/apcrda-refresh`); setMsg("Pictures redrawn"); onSaved(); }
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
        {apcrdaOn && plot.plotCode && <button className="btn alt sm" onClick={refreshApcrda} disabled={refreshing}>{refreshing ? "Redrawing…" : "Redraw pictures"}</button>}
        {msg && <span className="muted">{msg}</span>}
      </div>
    </div>
  );
}

/** One line to the seller from a signed-in buyer: sends a normal enquiry with their account name and phone. */
function QuickNote({ plotId, name, phone }: { plotId: number; name: string; phone: string }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<{ ok?: boolean; msg?: string; busy?: boolean }>({});
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setState({ busy: true });
    try { await api("POST", "/enquiries", { plotId, name, phone, message: text.trim(), consent: true }); setText(""); setState({ ok: true, msg: "Sent. The seller will see your name and number." }); }
    catch (x) { setState({ ok: false, msg: errorText(x) }); }
  }
  return (
    <form className="quicknote" onSubmit={send}>
      <label htmlFor="qn"><T>Tell the seller what you are looking for (optional)</T></label>
      <div className="qn-row">
        <input id="qn" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="e.g. Corner plot, ready to visit this week" />
        <button className="btn sm" disabled={!text.trim() || state.busy}><T>Send</T></button>
      </div>
      {state.msg ? <div className={"alert" + (state.ok ? " ok" : "")} role="status">{state.msg}</div>
        : <p className="muted tiny" style={{ margin: "6px 0 0" }}><T>The seller can see that you viewed their number, with your name and phone.</T></p>}
    </form>
  );
}

export default function PlotDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data: p, error, reload } = useGet<Plot>(`/plots/${id}`);
  const apcrdaOn = useApcrdaEnabled();
  const official = useGet<ApcrdaResult>(apcrdaOn && p?.plotCode ? `/apcrda/${encodeURIComponent(p.plotCode)}` : null);
  const near = useGet<(Plot & { distanceKm: number })[]>(p?.status === "approved" ? `/plots/${id}/nearby` : null);

  // Call / WhatsApp on a card land here, on the seller's contact box.
  const { hash } = useLocation();
  const loaded = !!p;
  useEffect(() => { if (loaded && hash === "#contact") document.getElementById("contact")?.scrollIntoView({ block: "center" }); }, [loaded, hash]);

  if (!p) return <div className="wrap" style={{ padding: 32 }}><Loading error={error} /></div>;
  const code = p.plotCode || `#${p.id}`;
  const costQs = `price=${Math.round(p.totalPrice)}`;
  // Rough monthly instalment: 80% loan, 20 years, 9% a year. A guide only; the Tools page lets people change every number.
  const emi = (() => { const r = 0.09 / 12, n = 240, loan = p.totalPrice * 0.8; return Math.round((loan * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1)); })();
  const shareText = `${p.title} in ${p.village}: ${inr(p.totalPrice)} (₹${p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd, ${p.sizeSqYd} sq.yd, ${p.facing} facing) on PropSara`;
  const live = p.status === "approved" && p.availability === "active";
  const sold = p.availability === "sold";

  return (
    <div className="detail">
      <nav className="subnav" aria-label="On this page"><div className="subnav-in"><div className="subnav-links">
        <button type="button" className="tool back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/search"))}><Icon name="back" size={17} /> Back</button>
        <a href="#overview" className="on"><T>Overview</T></a>
        <a href="#details"><T>Plot details</T></a>
        <a href="#price"><T>Price</T></a>
        {official.data && <a href="#official"><T>APCRDA record</T></a>}
        {p.lat != null && p.lng != null && <a href="#location"><T>Location</T></a>}
        </div>
        <Share title={p.title} text={shareText} />
      </div></nav>

      <div className="wrap">
        {sold && <div className="alert" role="status" style={{ margin: "12px 0" }}><b><T>This plot has been sold.</T></b> It is no longer available. <Link to="/search"><T>See similar plots</T></Link></div>}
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
              <h2><T>About this plot</T></h2>
              <p style={{ whiteSpace: "pre-line" }}>{p.description || `${p.type} plot of ${p.sizeSqYd} sq.yd, ${p.facing} facing, in ${p.village}.`}</p>
              <div className="hint">
                <Link className="btn alt sm" to={`/tools?tab=stamp&${costQs}`}><T>Stamp duty estimate</T></Link>
                <Link className="btn alt sm" to={`/tools?tab=emi&${costQs}`}><T>Loan EMI</T></Link>
                <Link className="btn alt sm" to={`/tools?tab=units&size=${p.sizeSqYd}`}><T>Convert units</T></Link>
              </div>
            </div>

            <div className="dcard" id="details">
              <h2><T>Plot details</T></h2>
              <dl className="kv">
                <dt><T>Plot code</T></dt><dd>{p.plotCodeHidden ? "Private. Ask us for it." : p.plotCode || "—"}{p.hidePlotCode && !p.plotCodeHidden ? " (hidden from buyers)" : ""}</dd>
                <dt><T>Type</T></dt><dd>{p.type}</dd>
                <dt><T>Area</T></dt><dd>{p.sizeSqYd} sq.yd</dd>
                <dt><T>Facing</T></dt><dd>{p.facing}</dd>
                <dt><T>Village</T></dt><dd><Link to={`/locations/${encodeURIComponent(p.village)}`}>{p.village}</Link></dd>
                <dt><T>Price per sq.yd</T></dt><dd>₹{p.pricePerSqYd.toLocaleString("en-IN")}</dd>
                <dt><T>Total value</T></dt><dd>{inr(p.totalPrice)}</dd>
                <dt><T>Posted</T></dt><dd>{new Date(p.createdAt).toLocaleDateString()}</dd>
              </dl>
            </div>

            <div className="dcard" id="price">
              <h2><T>Price</T></h2>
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
                  <h2 style={{ marginTop: 8 }}><T>Official plan view</T></h2>
                  {warns.map((w) => <div key={w} className="alert" style={{ marginBottom: 8 }}>{w} Ask the seller to explain before you pay.</div>)}
                  <Snapshot plot={o} copiedAt={official.data.fetchedAt} />
                  <ApcrdaFacts plot={o} />
                  <p className="muted" style={{ marginTop: 12 }}>From PropSara's copy of APCRDA's LPS records (<a href={APCRDA_LPS_APP} target="_blank" rel="noopener noreferrer">GIS @ Amaravati</a>), made {copyDate(official.data.fetchedAt)}. This shows the plot code exists in APCRDA's records. It does not prove who owns it. <Link to={`/plot-code?code=${encodeURIComponent(o.plotCode)}`}><T>Full APCRDA details</T></Link></p>
                </div>);
            })()}

            <VerifyOfficially plot={p} />

            {user?.role === "admin" && p.poster !== undefined && (
              <div className="dcard">
                <h2>Posted by <span className="pill pending" style={{ fontSize: ".7rem", verticalAlign: "middle" }}>admin only</span></h2>
                <p className="muted">Call or message the poster to confirm the listing, then tick what you checked below.</p>
                <PosterInfo poster={p.poster} plot={p} onChanged={reload} />
              </div>)}
            {user?.role === "admin" && <VerifyPanel key={p.id + String(p.verifiedOwner) + p.verifiedApproval} plot={p} onSaved={reload} />}

            {p.lat != null && p.lng != null && (
              <div className="dcard" id="location">
                <h2><T>Location</T></h2>
                <MapView plots={[p]} height={320} />
                <p className="muted"><T>Map pin is indicative. Contact us for the exact boundary.</T></p>
                <a className="btn alt sm" href={apcrdaViewerLink(p.lat, p.lng)} target="_blank" rel="noopener noreferrer"><T>Open in APCRDA interactive map</T></a>
              </div>)}
            {p.lat != null && p.lng != null && <NearbyPlaces lat={p.lat} lng={p.lng} />}
          </div>

          <aside className="dside">
            {!sold && <div className="dcard" id="contact">
              {(() => {
                const c = p.contact;
                const name = c ? c.name : SITE.seller;
                const phone = c?.phone ? `+${c.phone}` : SITE.phone;
                const wa = c?.phone ? `https://wa.me/${c.phone}?text=${encodeURIComponent(`Hi ${c.name}, I'm interested in your plot ${code} (${p.title}, ${p.village}) on PropSara.`)}` : waLink(`Hi PropSara, I'm interested in plot ${code} (${p.title}, ${p.village}).`);
                return (<>
                  <div className="contact-who">
                    <span className="ci"><Icon name="user" size={20} /></span>
                    <div>
                      <b>{c ? <Link to={`/sellers/${c.id}`}>{name}</Link> : name}</b>
                      <div className="muted">
                        {c ? <>{ACCOUNT_LABEL[c.accountType]}{c.phoneVerified && <> · <span className="ok-text"><T>✔ Verified phone</T></span></>}</> : <>Seller · <a href={`mailto:${SITE.email}`}>{SITE.email}</a></>}
                      </div>
                    </div>
                  </div>
                    <a className="btn wa lg" style={{ width: "100%" }} target="_blank" rel="noopener noreferrer" href={wa}><Icon name="whatsapp" size={18} /> Chat on WhatsApp</a>
                    <a className="btn alt lg" style={{ width: "100%", marginTop: 10 }} href={`tel:${phone}`}><Icon name="phone" size={18} /> Call {c?.phone ? fmtPhone(c.phone) : "now"}</a>
                    {live && <a className="btn alt lg jump-enquiry" style={{ width: "100%", marginTop: 10 }} href="#enquiry"><Icon name="mail" size={18} /> <T>Send an enquiry</T></a>}
                    {c?.phone && live && user?.phone && user.id !== p.ownerId && user.role !== "admin" && <QuickNote plotId={p.id} name={user.name} phone={user.phone} />}
                </>);
              })()}
            </div>}
            {live && (
              <div className="dcard" id="enquiry">
                <h3><T>Send an enquiry</T></h3>
                <LeadForm path="/enquiries" plotId={p.id} submitLabel="Send enquiry" extra={(g) => ({ message: g("message") })}>
                  <div><label htmlFor="pd-msg"><T>Message</T></label><textarea id="pd-msg" name="message" rows={3} maxLength={1000} /></div>
                </LeadForm>
              </div>)}
          </aside>
        </div>

        {near.data && near.data.length > 0 && (<>
          <h2 style={{ marginTop: 32 }}><T>Nearby plots</T></h2>
          <div className="grid">{near.data.map((n) => <PlotCard key={n.id} plot={n} distanceKm={n.distanceKm} />)}</div>
        </>)}
      </div>
    </div>
  );
}
