import { Link, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { api, errorText, photoUrl, useApcrdaPicture } from "../api";
import { SITE, waLink } from "../config";
import PlotArt from "./PlotArt";
import { isVerified } from "./Trust";
import { DropTag, FairChip } from "./Pricing";
import { useCompare } from "../compare";
import { ShareButton } from "./Share";
import EnquiryModal from "./EnquiryModal";
import Icon from "./Icon";
import { inr, type Plot } from "../types";
import { T } from "../i18n";

/** A plot's picture: APCRDA's medium-zoom plan view with a ring on the plot when it has a code, else the seller's photo, else generated art.
 * Used by the cards and by the search map's plot panel. */
export function PlotThumb({ plot: p }: { plot: Plot }) {
  const pic = useApcrdaPicture();
  const [planFailed, setPlanFailed] = useState(false);
  // A private plot number is never in the page, so its picture comes by listing number and is only the wide view.
  const plan = pic && !planFailed
    ? (p.plotCodeHidden ? pic(`/api/apcrda/plot/${p.id}/snapshot?zoom=far`)
      : /^[0-9A-Za-z-]{6,30}$/.test(p.plotCode) ? pic(`/api/apcrda/${encodeURIComponent(p.plotCode)}/snapshot?zoom=medium`) : null) : null;
  return plan ? (<><img className="cover" src={plan} alt="" loading="lazy" onError={() => setPlanFailed(true)} /><span className="ring" aria-hidden="true" /></>)
    : p.coverPhotoId ? <img className="cover" src={photoUrl(p.coverPhotoId)} alt="" loading="lazy" /> : <PlotArt id={p.id} />;
}

/** Call or WhatsApp the dealer or owner straight from a card or the plot panel. The number is not in the search list: it is fetched on the tap
 * (and, for a signed-in buyer, the seller gets the lead). */
export function useReach(p: Plot) {
  const [reachMsg, setReachMsg] = useState("");
  const [reaching, setReaching] = useState(false);
  async function reach(how: "call" | "wa") {
    if (reaching) return;
    setReaching(true); setReachMsg("");
    // WhatsApp opens in a new tab, which browsers only allow straight after a tap, so the tab is opened first and pointed at the chat once the number is known.
    const tab = how === "wa" ? window.open("about:blank", "_blank") : null;
    try {
      const d = await api<Plot>("GET", `/plots/${p.id}`);
      const c = d.contact;
      const digits = c?.phone ?? "";
      const msg = `Hi${c ? " " + c.name : " PropSara"}, I'm interested in plot ${p.plotCode || "#" + p.id} (${p.title}, ${p.village}) on PropSara.`;
      if (how === "call") window.location.href = `tel:${digits ? "+" + digits : SITE.phone}`;
      else {
        const href = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : waLink(msg);
        if (tab) tab.location.href = href; else window.open(href, "_blank", "noopener");
      }
    } catch (x) { tab?.close(); setReachMsg(errorText(x)); }
    finally { setReaching(false); }
  }
  return { reach, reaching, reachMsg };
}

/** `selected` (search list cards only): the plot picked on the map, outlined and scrolled into view (spec 2026-12-16-search-full-map, R2.3). */
export default function PlotCard({ plot: p, distanceKm, row = false, selected = false }: { plot: Plot; distanceKm?: number; row?: boolean; selected?: boolean }) {
  const navigate = useNavigate();
  const cmp = useCompare();
  const [enquiring, setEnquiring] = useState(false);
  const { reach, reaching, reachMsg } = useReach(p);
  const sqft = Math.round(p.sizeSqYd * 9);
  const days = Math.max(0, Math.floor((Date.now() - new Date(p.approvedAt ?? p.createdAt).getTime()) / 86_400_000));
  const listed = days === 0 ? "Listed today" : days === 1 ? "Listed yesterday" : days < 60 ? `Listed ${days} days ago` : `Listed ${new Date(p.approvedAt ?? p.createdAt).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
  const shareText = `${p.title} in ${p.village}: ${inr(p.totalPrice)} (₹${p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd, ${p.sizeSqYd} sq.yd, ${p.facing} facing) on PropSara`;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [selected]);

  // A click anywhere on the card opens the plot. Links, buttons and the Compare tick keep doing their own job,
  // and selecting text or Ctrl/Cmd-click (new tab) is left alone. The title is still a real link for keyboards and screen readers.
  const openPlot = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a,button,input,label,select,textarea")) return;
    if (window.getSelection()?.toString()) return;
    if (e.ctrlKey || e.metaKey) { window.open(`/plots/${p.id}`, "_blank", "noopener"); return; }
    navigate(`/plots/${p.id}`);
  };

  // Search list: a calm horizontal card. Picture, then what it is, the price, and the two ways to get in touch.
  if (row) return (
    <div className="rwrap" ref={box}><article className={"rcard clickable" + (selected ? " is-selected" : "")} aria-current={selected || undefined} onClick={openPlot}>
      <div className="rthumb-box">
        <Link to={`/plots/${p.id}`} className="rthumb" aria-label={`${p.title}, open details`}>
          <div className="rimg"><PlotThumb plot={p} /></div>
          <span className="ptype">{p.type}</span>
        </Link>
      </div>

      <div className="rbody">
        <div className="rhead">
          <h3 className="rtitle"><Link to={`/plots/${p.id}`}>{p.title}</Link></h3>
          <div className="rprice"><b>{inr(p.totalPrice)}</b><span>₹{p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd</span></div>
        </div>
        <p className="rmeta">{p.facing} facing · {sqft.toLocaleString("en-IN")} sq.ft · {p.village}{p.landmark ? `, near ${p.landmark}` : ""}{distanceKm !== undefined ? ` · ${distanceKm} km away` : ""}</p>
        <p className="rmeta faint">{p.plotCode ? `Plot ${p.plotCode} · ` : ""}{listed}</p>
        {(p.approvalAuthority || isVerified(p) || p.fairPrice || p.priceDrop) && (
          <div className="rbadges">
            {p.approvalAuthority && <span>{p.approvalAuthority} approved</span>}
            {isVerified(p) && <span className="tag-ok"><T>✔ Verified</T></span>}
            <FairChip p={p} /><DropTag p={p} />
          </div>)}
        <div className="rfoot">
          <label className="cmp"><input type="checkbox" checked={cmp.has(p.id)} disabled={!cmp.has(p.id) && cmp.full} onChange={() => cmp.toggle(p.id)} /> Compare</label>
          <div className="rbtns">
            <button type="button" className="btn alt sm icon" disabled={reaching} onClick={() => void reach("call")} aria-label={`Call the seller about ${p.title}`} title="Call the seller"><Icon name="phone" size={18} /></button>
            <button type="button" className="btn alt sm icon" disabled={reaching} onClick={() => void reach("wa")} aria-label={`WhatsApp the seller about ${p.title}`} title="WhatsApp the seller"><Icon name="whatsapp" size={18} /></button>
            <ShareButton title={p.title} text={shareText} path={`/plots/${p.id}`} className="btn alt sm icon" iconOnly />
          </div>
        </div>
        {reachMsg && <p className="rmeta" role="status" style={{ color: "var(--danger, #b3261e)" }}>{reachMsg}</p>}
      </div>
    </article></div>
  );

  return (
    <div className="card clickable" onClick={openPlot}>
      <Link to={`/plots/${p.id}`} className="thumb" aria-label={p.title}>
        <PlotThumb plot={p} />
        {p.badge && <span className="badge">{p.badge}</span>}
        <span className="area">{p.sizeSqYd}<small><T>sq.yd</T></small></span>
        <span className="kind">{p.type}</span>
      </Link>
      <div className="body">
        <div className="priceline"><span className="price">{inr(p.totalPrice)}</span><DropTag p={p} /></div>
        <div className="muted">₹{p.pricePerSqYd.toLocaleString("en-IN")} / sq.yd</div>
        <Link to={`/plots/${p.id}`}>{p.title}</Link>
        <div className="facts-line"><b>{p.sizeSqYd}</b> sq.yd <i>•</i> {sqft.toLocaleString("en-IN")} sq.ft <i>•</i> {p.type}{p.plotCode ? <> <i>•</i> <span title="Plot code">{p.plotCode}</span></> : null}</div>
        <div className="tags">
          {isVerified(p) && <span className="tag-ok"><T>✔ Verified</T></span>}
          {p.approvalAuthority && <span>{p.approvalAuthority} approved</span>}
          <FairChip p={p} />
          <span>{p.facing} facing</span><span>{p.village}</span>
          {p.landmark && <span>{p.landmark}</span>}
          {distanceKm !== undefined && <span>{distanceKm} km away</span>}
        </div>
        <div className="muted listed">{listed}</div>
        <label className="cmp"><input type="checkbox" checked={cmp.has(p.id)} disabled={!cmp.has(p.id) && cmp.full} onChange={() => cmp.toggle(p.id)} /> Compare</label>
        <div className="actions two">
          <Link className="btn" to={`/plots/${p.id}`}><T>View Details</T></Link>
          <button type="button" className="btn alt" onClick={() => setEnquiring(true)} aria-haspopup="dialog"><T>Send Enquiry</T></button>
        </div>
      </div>
      {enquiring && <EnquiryModal plotId={p.id} title={p.title} onClose={() => setEnquiring(false)} />}
    </div>
  );
}
