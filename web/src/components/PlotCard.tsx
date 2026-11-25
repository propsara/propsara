import { Link, useNavigate } from "react-router-dom";
import { useState } from "react";
import { apiUrl, photoUrl, useApcrdaEnabled } from "../api";
import PlotArt from "./PlotArt";
import { isVerified } from "./Trust";
import { DropTag, FairChip } from "./Pricing";
import { useCompare } from "../compare";
import { SITE, waLink } from "../config";
import { ShareButton } from "./Share";
import EnquiryModal from "./EnquiryModal";
import Icon from "./Icon";
import { inr, type Plot } from "../types";
import { T } from "../i18n";

export default function PlotCard({ plot: p, distanceKm, row = false }: { plot: Plot; distanceKm?: number; row?: boolean }) {
  const navigate = useNavigate();
  const cmp = useCompare();
  // Thumbnail: APCRDA's medium-zoom plan view when the plot has a code, else the seller's photo, else generated art.
  const apcrdaOn = useApcrdaEnabled();
  const [planFailed, setPlanFailed] = useState(false);
  const [enquiring, setEnquiring] = useState(false);
  // A private plot number is never in the page, so its picture comes by listing number and is only the wide view.
  const plan = apcrdaOn && !planFailed
    ? (p.plotCodeHidden ? apiUrl(`/api/apcrda/plot/${p.id}/snapshot?zoom=far`)
      : /^[0-9A-Za-z-]{6,30}$/.test(p.plotCode) ? apiUrl(`/api/apcrda/${encodeURIComponent(p.plotCode)}/snapshot?zoom=medium`) : null) : null;
  const sqft = Math.round(p.sizeSqYd * 9);
  const days = Math.max(0, Math.floor((Date.now() - new Date(p.approvedAt ?? p.createdAt).getTime()) / 86_400_000));
  const listed = days === 0 ? "Listed today" : days === 1 ? "Listed yesterday" : days < 60 ? `Listed ${days} days ago` : `Listed ${new Date(p.approvedAt ?? p.createdAt).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
  const shareText = `${p.title} in ${p.village}: ${inr(p.totalPrice)} (₹${p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd, ${p.sizeSqYd} sq.yd, ${p.facing} facing) on SaraProps`;
  const thumb = plan ? (<><img className="cover" src={plan} alt="" loading="lazy" onError={() => setPlanFailed(true)} /><span className="ring" aria-hidden="true" /></>)
    : p.coverPhotoId ? <img className="cover" src={photoUrl(p.coverPhotoId)} alt="" loading="lazy" /> : <PlotArt id={p.id} />;
  const waMsgLink = waLink(`Hi SaraProps, I'm interested in plot ${p.plotCode || "#" + p.id} (${p.title}, ${p.village}).`);
  const waMsg = `Hi SaraProps, I'm interested in plot ${p.plotCode || "#" + p.id} (${p.title}, ${p.village}).`;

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
    <div className="rwrap"><article className="rcard clickable" onClick={openPlot}>
      <div className="rthumb-box">
        <Link to={`/plots/${p.id}`} className="rthumb" aria-label={`${p.title}, open details`}>
          <div className="rimg">{thumb}</div>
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
            <a className="btn alt sm" href={`tel:${SITE.phone}`} aria-label={`Call about ${p.title}`}><Icon name="phone" size={15} /> Call</a>
            <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={waLink(waMsg)} aria-label={`WhatsApp about ${p.title}`}><Icon name="whatsapp" size={15} /> WhatsApp</a>
            <ShareButton title={p.title} text={shareText} path={`/plots/${p.id}`} className="btn alt sm icon" iconOnly />
          </div>
        </div>
      </div>
    </article></div>
  );

  return (
    <div className="card clickable" onClick={openPlot}>
      <Link to={`/plots/${p.id}`} className="thumb" aria-label={p.title}>
        {plan ? (<><img className="cover" src={plan} alt="" loading="lazy" onError={() => setPlanFailed(true)} /><span className="ring" aria-hidden="true" /></>)
          : p.coverPhotoId ? <img className="cover" src={photoUrl(p.coverPhotoId)} alt="" loading="lazy" /> : <PlotArt id={p.id} />}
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
