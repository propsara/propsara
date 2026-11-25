import { Link, useParams } from "react-router-dom";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import PlotCard from "../components/PlotCard";
import { ACCOUNT_LABEL, type AccountType, type Plot } from "../types";

interface Seller {
  id: number; name: string; accountType: AccountType; phoneVerified: boolean; emailVerified: boolean; joinedAt: string;
  liveListings: number; soldListings: number; totalListings: number; plots: Plot[];
}

/** A dealer's or owner's public page: who they are and their live plots. No phone or email here; buyers reach them from a plot page. */
export default function SellerProfile() {
  const { id } = useParams();
  const { data: s, error } = useGet<Seller>(`/sellers/${id}`);
  if (!s) return <div className="wrap" style={{ padding: 32 }}><Loading error={error} /></div>;
  const since = new Date(s.joinedAt).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  return (
    <section className="acct"><div className="wrap">
      <div className="crumbs"><Link to="/">Home</Link> / <Link to="/search">Plots</Link> / {s.name}</div>
      <header className="panel acct-head">
        <span className="avatar" aria-hidden="true">{(s.name.trim()[0] ?? "?").toUpperCase()}</span>
        <div className="acct-id">
          <h1>{s.name}</h1>
          <div className="acct-badges">
            <span className="pill">{ACCOUNT_LABEL[s.accountType]}</span>
            {s.phoneVerified && <span className="pill approved">✔ Verified phone</span>}
            <span className="muted tiny">Member since {since}</span>
          </div>
        </div>
        <div className="seller-stats">
          <div><b>{s.liveListings}</b><span>Live plots</span></div>
          <div><b>{s.soldListings}</b><span>Sold</span></div>
        </div>
      </header>
      <h2 style={{ margin: "8px 0 14px" }}>Plots for sale ({s.plots.length})</h2>
      {s.plots.length === 0 ? <div className="empty info" role="status"><b>No live plots right now</b><p className="muted">Check back soon, or browse all plots.</p><Link className="btn" to="/search">Browse plots</Link></div> : <div className="grid">{s.plots.map((p) => <PlotCard key={p.id} plot={p} />)}</div>}
    </div></section>
  );
}
