import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import PlotCard from "../components/PlotCard";
import { useAuth } from "../auth";
import type { Plot, Meta, PlotPage } from "../types";
import type { Enq } from "./MyListings";
import { T } from "../i18n";

const TYPES = [["", "All plots"], ["Residential", "Residential"], ["Commercial", "Commercial"]] as const;

/** For signed-in sellers: how their listings are doing, and the next things they usually do. */
function SellerStrip({ name, plots, enquiries }: { name: string; plots: Plot[]; enquiries: Enq[] }) {
  const live = plots.filter((p) => p.status === "approved" && p.availability === "active");
  const views = plots.reduce((n, p) => n + (p.views ?? 0), 0);
  const fresh = enquiries.filter((e) => e.status === "new").length;
  const review = plots.filter((p) => p.status === "pending").length;
  return (
    <div className="seller-strip"><div className="wrap">
      <div className="ss-hi"><b>Welcome back, {name.split(" ")[0]}</b>
        <span className="muted">{fresh > 0 ? `${fresh} new enquir${fresh === 1 ? "y is" : "ies are"} waiting for a reply.` : review > 0 ? `${review} listing${review === 1 ? " is" : "s are"} in review.` : "Here is how your listings are doing."}</span></div>
      <ul className="ss-stats">
        <li><b>{live.length}</b><span><T>Live listings</T></span></li>
        <li><b>{views}</b><span><T>Views</T></span></li>
        <li className={fresh ? "hot" : ""}><b>{fresh}</b><span><T>New enquiries</T></span></li>
      </ul>
      <div className="ss-act">
        {fresh > 0 && <Link className="btn sm" to="/account?tab=enquiries"><T>Reply to enquiries</T></Link>}
        <Link className={"btn sm" + (fresh > 0 ? " alt" : "")} to="/post"><T>Post property</T></Link>
        <Link className="btn alt sm" to="/account"><T>My listings</T></Link>
      </div>
    </div></div>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const mine = useGet<Plot[]>(user ? "/my/plots" : null);
  const enq = useGet<Enq[]>(user ? "/my/enquiries" : null);
  const isSeller = !!user && (mine.data?.length ?? 0) > 0;
  const meta = useGet<Meta>("/meta");
  const latest = useGet<PlotPage>("/plots?limit=4");
  const [q, setQ] = useState({ type: "", village: "", maxPrice: "" });

  function search(e: FormEvent) {
    e.preventDefault();
    const sp = new URLSearchParams(Object.entries(q).filter(([, v]) => v));
    navigate("/search?" + sp.toString());
  }

  return (
    <>
      {isSeller && <SellerStrip name={user!.name} plots={mine.data!} enquiries={enq.data ?? []} />}
      <div className="hero"><div className="wrap">
        <span className="eyebrow"><T>Amaravati · APCRDA LPS plots</T></span>
        <h1>Own a plot in the <em>capital city</em> of Andhra Pradesh</h1>
        <p className="lead">Browse Land Pooling Scheme (LPS) plots across Amaravati's villages. Compare prices per sq.yd, see approvals and documents, view plots on the map, and talk to us directly on call or WhatsApp.</p>

        <form className="searchbar" onSubmit={search}>
          <div className="seg" role="tablist" aria-label="Property type">
            {TYPES.map(([v, l]) => (
              <button type="button" key={v} role="tab" aria-selected={q.type === v} className={q.type === v ? "on" : ""} onClick={() => setQ({ ...q, type: v })}><T>{l}</T></button>))}
          </div>
          <div className="row">
            <div><label htmlFor="h-vil"><T>Village</T></label>
              <select id="h-vil" value={q.village} onChange={(e) => setQ({ ...q, village: e.target.value })}>
                <option value=""><T>All Amaravati villages</T></option>{meta.data?.villages.map((v) => <option key={v.name}>{v.name}</option>)}</select></div>
            <div><label htmlFor="h-price"><T>Budget</T></label>
              <select id="h-price" value={q.maxPrice} onChange={(e) => setQ({ ...q, maxPrice: e.target.value })}>
                <option value=""><T>Any budget</T></option><option value="2500000"><T>Under ₹25L</T></option><option value="5000000"><T>Under ₹50L</T></option><option value="10000000"><T>Under ₹1 Cr</T></option></select></div>
            <button className="btn lg"><T>Search LPS plots</T></button>
          </div>
        </form>

        {!isSeller && <p className="hero-sell"><T>Selling a plot?</T> <Link to="/post"><T>Post your property →</T></Link></p>}

        {meta.data && <div className="hero-stats">
          <div><b>{meta.data.total}</b><span><T>Active listings</T></span></div>
          <div><b>₹{meta.data.avgPricePerSqYd.toLocaleString("en-IN")}</b><span><T>Avg per sq.yd</T></span></div>
          <div><b>{meta.data.villages.length}</b><span><T>Villages</T></span></div>
        </div>}
      </div></div>

      <section><div className="wrap">
        <div className="sec-head"><div><div className="kicker"><T>Fresh on the market</T></div><h2><T>Latest LPS plots in Amaravati</T></h2></div><Link className="more" to="/search"><T>Browse all →</T></Link></div>
        {latest.data ? <div className="grid">{latest.data.items.map((p) => <PlotCard key={p.id} plot={p} />)}</div> : <Loading error={latest.error} />}
      </div></section>

      {user && !isSeller && mine.data && (
        <section className="sell-slim"><div className="wrap">
          <span><b><T>Have a plot to sell?</T></b> <span className="muted"><T>Buyers on PropSara call or WhatsApp you directly.</T></span></span>
          <Link className="btn sm" to="/post"><T>Post your property</T></Link>
        </div></section>
      )}

      {!user && <section className="sell-band"><div className="wrap">
        <div className="sell-head">
          <div className="kicker"><T>For dealers and owners</T></div>
          <h2><T>Put your plot in front of buyers who are already looking</T></h2>
          <p className="muted"><T>Buyers search PropSara by village, price and size. List your plot and they call or WhatsApp you directly.</T></p>
          <div className="sell-cta"><Link className="btn lg" to="/post"><T>Post your property</T></Link><Link className="btn alt lg" to="/register"><T>Create a seller account</T></Link></div>
          {meta.data && <ul className="sell-proof">
            <li><b>{meta.data.total}</b> <T>plots live</T></li>
            {!!meta.data.sellers && <li><b>{meta.data.sellers}</b> <T>dealers and owners</T></li>}
            <li><b>{meta.data.villages.length}</b> <T>villages</T></li>
          </ul>}
        </div>
        <div className="sell-grid">
          <div className="feat"><div className="ico">📞</div><h3><T>Direct enquiries</T></h3><p className="muted"><T>Buyers reach you on call or WhatsApp. No middleman and no commission.</T></p></div>
          <div className="feat"><div className="ico">✅</div><h3><T>Fill in seconds</T></h3><p className="muted"><T>Enter your APCRDA plot code and we fill in the village, size and approval details for you.</T></p></div>
          <div className="feat"><div className="ico">📊</div><h3><T>See what works</T></h3><p className="muted"><T>Views and enquiries on every listing, plus follow-up status and notes for each buyer.</T></p></div>
          <div className="feat"><div className="ico">🔝</div><h3><T>Stay on top</T></h3><p className="muted"><T>Move your listing back to the top of the newest plots once a week.</T></p></div>
        </div>
      </div></section>}

      <section className="alt"><div className="wrap">
        <div className="sec-head"><div><div className="kicker"><T>Capital region</T></div><h2><T>Explore by village</T></h2></div></div>
        <div className="grid">{meta.data?.villages.map((v) => (
          <Link key={v.name} className="feat vil" to={`/locations/${encodeURIComponent(v.name)}`}>
            <div className="ico">📍</div>
            <h3>{v.name}</h3>
            <p className="muted">{v.count} plot{v.count === 1 ? "" : "s"} · avg ₹{v.avgPricePerSqYd.toLocaleString("en-IN")}/sq.yd</p>
          </Link>))}</div>
      </div></section>

      <section><div className="wrap">
        <div className="sec-head"><div><div className="kicker"><T>New to LPS plots?</T></div><h2><T>What is an LPS plot?</T></h2></div></div>
        <div className="two" style={{ alignItems: "start" }}>
          <div>
            <p>Under the Land Pooling Scheme, farmers who gave their land for the Amaravati capital received developed, returnable plots in the capital region, both residential and commercial. Those plot owners can sell to buyers like you.</p>
            <p>Each plot is tied to an allotment, a plot code and its layout approval, so checking the paperwork matters more than anything else when you buy.</p>
            <p className="muted">General information only, not legal advice. Confirm the details of any plot with APCRDA and a local advocate before you pay.</p>
          </div>
          <div className="panel">
            <h3><T>Before you buy</T></h3>
            <ul className="checks">
              <li className="ok"><b><T>1. Check the plot code and approval</T></b><span><T>Match them with the allotment and layout records.</T></span></li>
              <li className="ok"><b><T>2. Ask for the documents</T></b><span><T>EC, title deed, passbook, approval copy and tax receipts.</T></span></li>
              <li className="ok"><b><T>3. Budget the full cost</T></b><span><T>Add stamp duty and registration, and plan your EMI.</T></span></li>
            </ul>
            <div className="hint"><Link className="btn alt sm" to="/tools?tab=stamp"><T>Stamp duty estimate</T></Link><Link className="btn alt sm" to="/plot-code"><T>Plot code lookup</T></Link></div>
          </div>
        </div>
      </div></section>

      <section className="alt"><div className="wrap">
        <div className="sec-head"><div><div className="kicker"><T>Buy smarter</T></div><h2><T>Tools that save you time</T></h2></div></div>
        <div className="cards3">
          <Link className="feat" to="/plot-code"><div className="ico">🔎</div><h3><T>Plot code lookup</T></h3><p className="muted"><T>Enter a plot code to see its location, area price context and nearby plots.</T></p></Link>
          <Link className="feat" to="/search"><div className="ico">🗺️</div><h3><T>Search on the map</T></h3><p className="muted"><T>Filter plots and the list follows as you move around the map.</T></p></Link>
          <Link className="feat" to="/contact?topic=plot"><div className="ico">📝</div><h3><T>Buyer requirement</T></h3><p className="muted"><T>Can't find the right plot? Tell us what you need and we'll match it.</T></p></Link>
          <Link className="feat" to="/tools"><div className="ico">🧮</div><h3><T>Buyer tools</T></h3><p className="muted"><T>Convert gajam, cents and acres, and estimate stamp duty and EMI.</T></p></Link>
          <Link className="feat" to="/post"><div className="ico">🏷️</div><h3><T>Sell your plot</T></h3><p className="muted"><T>Post your property and reach buyers directly. Listings go live after a quick review.</T></p></Link>
        </div>
      </div></section>
    </>
  );
}
