import { Link, useNavigate } from "react-router-dom";
import { useState } from "react";
import { apiUrl, photoUrl, useApcrdaEnabled } from "../api";
import { useAuth } from "../auth";
import PlotArt from "./PlotArt";
import { isVerified } from "./Trust";
import { DropTag, FairChip } from "./Pricing";
import { useCompare } from "../compare";
import { SITE, waLink } from "../config";
import { inr, type Plot } from "../types";

export default function PlotCard({ plot: p, distanceKm }: { plot: Plot; distanceKm?: number }) {
  const { user, favs, toggleFav } = useAuth();
  const navigate = useNavigate();
  const cmp = useCompare();
  const fav = favs.has(p.id);
  // Thumbnail: APCRDA's medium-zoom plan view when the plot has a code, else the seller's photo, else generated art.
  const apcrdaOn = useApcrdaEnabled();
  const [planFailed, setPlanFailed] = useState(false);
  const plan = apcrdaOn && !planFailed && /^[0-9A-Za-z-]{6,30}$/.test(p.plotCode)
    ? apiUrl(`/api/apcrda/${encodeURIComponent(p.plotCode)}/snapshot?zoom=medium`) : null;
  return (
    <div className="card">
      <Link to={`/plots/${p.id}`} className="thumb" aria-label={p.title}>
        {plan ? (<><img className="cover" src={plan} alt="" loading="lazy" onError={() => setPlanFailed(true)} /><span className="ring" aria-hidden="true" /></>)
          : p.coverPhotoId ? <img className="cover" src={photoUrl(p.coverPhotoId)} alt="" loading="lazy" /> : <PlotArt id={p.id} />}
        {p.badge && <span className="badge">{p.badge}</span>}
        <span className="area">{p.sizeSqYd}<small>sq.yd</small></span>
        <span className="kind">{p.type}</span>
      </Link>
      <button className="fav" aria-label={fav ? "Remove favorite" : "Add favorite"}
        onClick={() => (user ? toggleFav(p.id).catch(() => {}) : navigate("/login", { state: { from: `/plots/${p.id}` } }))}>
        {fav ? "♥" : "♡"}
      </button>
      <div className="body">
        <div className="priceline"><span className="price">{inr(p.totalPrice)}</span><DropTag p={p} /></div>
        <div className="muted">₹{p.pricePerSqYd.toLocaleString("en-IN")} / sq.yd</div>
        <Link to={`/plots/${p.id}`}>{p.title}</Link>
        <div className="tags">
          {isVerified(p) && <span className="tag-ok">✔ Verified</span>}
          <FairChip p={p} />
          <span>{p.facing} facing</span><span>{p.village}</span>
          {p.landmark && <span>{p.landmark}</span>}
          {distanceKm !== undefined && <span>{distanceKm} km away</span>}
        </div>
        <label className="cmp"><input type="checkbox" checked={cmp.has(p.id)} disabled={!cmp.has(p.id) && cmp.full} onChange={() => cmp.toggle(p.id)} /> Compare</label>
        <div className="actions">
          <a className="btn alt sm" href={`tel:${SITE.phone}`}>Call</a>
          <a className="btn wa sm" target="_blank" rel="noopener noreferrer"
            href={waLink(`Hi SaraProps, I'm interested in plot ${p.plotCode || "#" + p.id} (${p.title}, ${p.village}).`)}>WhatsApp</a>
        </div>
      </div>
    </div>
  );
}
