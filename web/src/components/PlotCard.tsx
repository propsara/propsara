import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { SITE, waLink } from "../config";
import { inr, type Plot } from "../types";

export default function PlotCard({ plot: p, distanceKm }: { plot: Plot; distanceKm?: number }) {
  const { user, favs, toggleFav } = useAuth();
  const navigate = useNavigate();
  const fav = favs.has(p.id);
  return (
    <div className="card">
      <Link to={`/plots/${p.id}`} className="thumb" aria-label={p.title}>
        {p.badge && <span className="badge">{p.badge}</span>}
      </Link>
      <button className="fav" aria-label={fav ? "Remove favorite" : "Add favorite"}
        onClick={() => (user ? toggleFav(p.id).catch(() => {}) : navigate("/login", { state: { from: `/plots/${p.id}` } }))}>
        {fav ? "♥" : "♡"}
      </button>
      <div className="body">
        <div className="price">{inr(p.totalPrice)}</div>
        <div className="muted">₹{p.pricePerSqYd.toLocaleString("en-IN")} / sq.yd · {p.sizeSqYd} sq.yd</div>
        <Link to={`/plots/${p.id}`}>{p.title}</Link>
        <div className="tags">
          <span>{p.type}</span><span>{p.facing} facing</span><span>{p.village}</span>
          {p.landmark && <span>{p.landmark}</span>}
          {distanceKm !== undefined && <span>{distanceKm} km away</span>}
        </div>
        <div className="actions">
          <a className="btn alt" href={`tel:${SITE.phone}`}>Call</a>
          <a className="btn wa" target="_blank" rel="noopener noreferrer"
            href={waLink(`Hi SaraProps, I'm interested in plot ${p.plotCode || "#" + p.id} (${p.title}, ${p.village}).`)}>WhatsApp</a>
        </div>
      </div>
    </div>
  );
}
