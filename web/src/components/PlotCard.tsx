import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { SITE, waLink } from "../config";
import { inr, type Plot } from "../types";

const PALETTES: [string, string][] = [
  ["#10b981", "#0f766e"], ["#0ea5a4", "#155e75"], ["#22c55e", "#15803d"], ["#f59e0b", "#b45309"], ["#14b8a6", "#1e40af"],
];

/** Generated survey-map style artwork, unique per plot (no photos needed). */
function PlotArt({ id }: { id: number }) {
  const [a, b] = PALETTES[id % PALETTES.length];
  const gid = `g${id}`;
  const skew = (id * 7) % 18;
  return (
    <svg viewBox="0 0 300 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".4" /></linearGradient>
        <pattern id={`p${id}`} width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#fff" strokeOpacity=".14" /></pattern>
      </defs>
      <rect width="300" height="150" fill={`url(#${gid})`} />
      <rect width="300" height="150" fill={`url(#p${id})`} />
      <path d={`M${150 + skew} 28 L${248 - skew} 66 L${150 - skew / 2} 112 L${52 + skew} 70 Z`} fill="#fff" fillOpacity=".2" stroke="#fff" strokeOpacity=".75" strokeWidth="1.5" strokeDasharray="5 4" />
      <circle cx={150 + skew / 3} cy="66" r="6" fill="#fcd34d" stroke="#fff" strokeWidth="2" />
      <rect width="300" height="150" fill={`url(#s${id})`} />
    </svg>
  );
}

export default function PlotCard({ plot: p, distanceKm }: { plot: Plot; distanceKm?: number }) {
  const { user, favs, toggleFav } = useAuth();
  const navigate = useNavigate();
  const fav = favs.has(p.id);
  return (
    <div className="card">
      <Link to={`/plots/${p.id}`} className="thumb" aria-label={p.title}>
        <PlotArt id={p.id} />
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
