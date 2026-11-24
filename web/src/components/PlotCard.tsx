import { Link, useNavigate } from "react-router-dom";
import { photoUrl } from "../api";
import { useAuth } from "../auth";
import PlotArt from "./PlotArt";
import { isVerified } from "./Trust";
import { SITE, waLink } from "../config";
import { inr, type Plot } from "../types";

export default function PlotCard({ plot: p, distanceKm }: { plot: Plot; distanceKm?: number }) {
  const { user, favs, toggleFav } = useAuth();
  const navigate = useNavigate();
  const fav = favs.has(p.id);
  return (
    <div className="card">
      <Link to={`/plots/${p.id}`} className="thumb" aria-label={p.title}>
        {p.coverPhotoId ? <img className="cover" src={photoUrl(p.coverPhotoId)} alt="" loading="lazy" /> : <PlotArt id={p.id} />}
        {p.badge && <span className="badge">{p.badge}</span>}
        <span className="area">{p.sizeSqYd}<small>sq.yd</small></span>
        <span className="kind">{p.type}</span>
      </Link>
      <button className="fav" aria-label={fav ? "Remove favorite" : "Add favorite"}
        onClick={() => (user ? toggleFav(p.id).catch(() => {}) : navigate("/login", { state: { from: `/plots/${p.id}` } }))}>
        {fav ? "♥" : "♡"}
      </button>
      <div className="body">
        <div className="price">{inr(p.totalPrice)}</div>
        <div className="muted">₹{p.pricePerSqYd.toLocaleString("en-IN")} / sq.yd</div>
        <Link to={`/plots/${p.id}`}>{p.title}</Link>
        <div className="tags">
          {isVerified(p) && <span className="tag-ok">✔ Verified</span>}
          <span>{p.facing} facing</span><span>{p.village}</span>
          {p.landmark && <span>{p.landmark}</span>}
          {distanceKm !== undefined && <span>{distanceKm} km away</span>}
        </div>
        <div className="actions">
          <a className="btn alt sm" href={`tel:${SITE.phone}`}>Call</a>
          <a className="btn wa sm" target="_blank" rel="noopener noreferrer"
            href={waLink(`Hi SaraProps, I'm interested in plot ${p.plotCode || "#" + p.id} (${p.title}, ${p.village}).`)}>WhatsApp</a>
        </div>
      </div>
    </div>
  );
}
