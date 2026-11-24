import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth";
import { useGet } from "../api";
import { LeadForm, Loading } from "../components/bits";
import MapView from "../components/MapView";
import PlotCard from "../components/PlotCard";
import { SITE, waLink } from "../config";
import { inr, type Plot } from "../types";

export default function PlotDetail() {
  const { id } = useParams();
  const { user, favs, toggleFav } = useAuth();
  const navigate = useNavigate();
  const { data: p, error } = useGet<Plot>(`/plots/${id}`);
  const near = useGet<(Plot & { distanceKm: number })[]>(p?.status === "approved" ? `/plots/${id}/nearby` : null);

  if (!p) return <div className="wrap" style={{ padding: 32 }}><Loading error={error} /></div>;
  const fav = favs.has(p.id);
  const code = p.plotCode || `#${p.id}`;

  return (
    <section><div className="wrap">
      <div className="crumbs"><Link to="/">Home</Link> / <Link to="/buy">Plots</Link> / <Link to={`/locations/${encodeURIComponent(p.village)}`}>{p.village}</Link> / {code}</div>
      {p.status !== "approved" && <div className="alert" style={{ marginBottom: 12 }}>This listing is <b>{p.status}</b> and only visible to you.</div>}
      <div className="two">
        <div>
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
          </div>
          {p.description && <p>{p.description}</p>}
          {p.lat != null && p.lng != null && (<>
            <h2>Location</h2>
            <MapView plots={[p]} height={300} />
            <p className="muted">Map pin is indicative. Contact us for the exact boundary.</p>
          </>)}
        </div>
        <aside className="panel">
          <div className="price">{inr(p.totalPrice)}</div>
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
