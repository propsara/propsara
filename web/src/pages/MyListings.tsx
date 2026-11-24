import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errorText, photoUrl } from "../api";
import { Loading } from "../components/bits";
import PlotArt from "../components/PlotArt";
import { DropTag, FairChip } from "../components/Pricing";
import { fmtPhone, inr, type Plot } from "../types";

export interface Enq { id: number; plotId: number; plotTitle: string; name: string; phone: string; message: string; createdAt: string }
type Res<T> = { data?: T; error?: string; reload: () => void };

const digits = (s: string) => s.replace(/\D/g, "");
const waNumber = (s: string) => (digits(s).length === 10 ? "91" : "") + digits(s);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** A "not found" answer just means there are no records yet, so it shows the friendly empty state, not a red error. */
const noRecords = (error?: string) => !!error && /not found/i.test(error);

export function EnquiriesPanel({ enq }: { enq: Res<Enq[]> }) {
  const none = noRecords(enq.error);
  if (!enq.data && !none) return <Loading error={enq.error} />;
  if (none || enq.data!.length === 0) return (
    <div className="empty info" role="status"><b>No enquiries found</b><p className="muted">When a buyer asks about one of your plots it appears here, and we email you if your email is verified.</p></div>);
  return (
    <ul className="enq-list">
      {enq.data!.map((e) => (
        <li key={e.id} className="enq">
          <div className="enq-main">
            <div className="enq-top"><b>{e.name}</b><span className="muted tiny">{when(e.createdAt)}</span></div>
            <Link className="enq-plot" to={`/plots/${e.plotId}`}>{e.plotTitle}</Link>
            <p className={e.message ? "enq-msg" : "enq-msg muted"}>{e.message || "No message"}</p>
          </div>
          <div className="enq-act">
            <span className="muted tiny">{fmtPhone(digits(e.phone)) || e.phone}</span>
            <a className="btn alt sm" href={`tel:${e.phone.replace(/[^\d+]/g, "")}`}>Call</a>
            <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${waNumber(e.phone)}?text=${encodeURIComponent(`Hi ${e.name}, thanks for your enquiry about "${e.plotTitle}" on SaraProps.`)}`}>WhatsApp</a>
          </div>
        </li>))}
    </ul>
  );
}

type Filter = "all" | "live" | "review" | "inactive" | "sold";
/** One label per listing: review status first, then whether it is on the market. */
export function stateOf(p: Pick<Plot, "status" | "availability">): { key: Filter | "rejected"; label: string } {
  if (p.availability === "sold") return { key: "sold", label: "Sold" };
  if (p.status === "pending") return { key: "review", label: "In review" };
  if (p.status === "rejected") return { key: "rejected", label: "Rejected" };
  return p.availability === "inactive" ? { key: "inactive", label: "Inactive" } : { key: "live", label: "Live" };
}
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export function ListingsPanel({ plots, enquiries }: { plots: Res<Plot[]>; enquiries?: Enq[] }) {
  const { data, error, reload } = plots;
  const [err, setErr] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  async function remove(p: Plot) {
    if (!confirm(`Delete "${p.title}"? This cannot be undone.`)) return;
    try { await api("DELETE", `/plots/${p.id}`); reload(); } catch (x) { setErr(errorText(x)); }
  }
  async function setAvailability(p: Plot, availability: Plot["availability"]) {
    if (availability === "sold" && !confirm(`Mark "${p.title}" as sold? It will be taken off the site.`)) return;
    setBusyId(p.id); setErr("");
    try { await api("PATCH", `/plots/${p.id}/availability`, { availability }); reload(); } catch (x) { setErr(errorText(x)); }
    setBusyId(null);
  }
  const none = noRecords(error);
  if (!data && !none) return <Loading error={error} />;
  if (none || data!.length === 0) return (
    <div className="empty info" role="status"><b>No listings found</b><p className="muted">Post your first plot. New listings are reviewed before they go live.</p><Link className="btn" to="/post">Post property</Link></div>);
  const stats = new Map<number, { n: number; last: string }>();
  for (const e of enquiries ?? []) { const c = stats.get(e.plotId); stats.set(e.plotId, { n: (c?.n ?? 0) + 1, last: c && c.last > e.createdAt ? c.last : e.createdAt }); }
  const list = data!;
  const counts: Record<Filter, number> = { all: list.length, live: 0, review: 0, inactive: 0, sold: 0 };
  for (const p of list) { const k = stateOf(p).key; if (k !== "rejected") counts[k]++; }
  const chips: [Filter, string][] = [["all", "All"], ["live", "Live"], ["review", "In review"], ["inactive", "Inactive"], ["sold", "Sold"]];
  const shown = filter === "all" ? list : list.filter((p) => stateOf(p).key === filter);
  return (
    <>
      <div className="chips" style={{ marginBottom: 16 }} role="group" aria-label="Filter listings">
        {chips.map(([k, label]) => <button key={k} type="button" className={"chip" + (filter === k ? " on" : "")} onClick={() => setFilter(k)}>{label} ({counts[k]})</button>)}
      </div>
      {err && <div className="alert" style={{ marginBottom: 12 }}>{err}</div>}
      {shown.length === 0 && <p className="muted">Nothing here.</p>}
      <div className="lst-list">
        {shown.map((p) => {
          const st = stateOf(p);
          const e = stats.get(p.id);
          const busy = busyId === p.id;
          const off = st.key === "inactive" || st.key === "sold";
          return (
            <article key={p.id} className={"lcard" + (off ? " off" : "")}>
              <Link to={`/plots/${p.id}`} className="lc-img" aria-label={`${p.title}, open`}>
                {p.coverPhotoId ? <img src={photoUrl(p.coverPhotoId)} alt="" loading="lazy" /> : <PlotArt id={p.id} />}
                <span className={`pill ${st.key}`}>{st.label}</span>
                {p.photoCount > 0 && <span className="lc-photos">{p.photoCount} photo{p.photoCount === 1 ? "" : "s"}</span>}
              </Link>
              <div className="lc-main">
                <div className="lc-head">
                  <Link to={`/plots/${p.id}`} className="lst-title">{p.title}</Link>
                  <div className="lc-tags">
                    <span className="tag">{p.type}</span><span className="tag">{p.facing} facing</span><span className="tag">{p.sizeSqYd} sq.yd</span>
                    {p.approvalAuthority && <span className="tag">{p.approvalAuthority}{p.approvalNumber ? ` ${p.approvalNumber}` : ""}</span>}
                    {p.verifiedOwner && <span className="tag ok">✔ Owner verified</span>}
                    {p.verifiedApproval && <span className="tag ok">✔ Approval verified</span>}
                    <DropTag p={p} /><FairChip p={p} />
                  </div>
                </div>
                <dl className="lc-facts">
                  <div><dt>Price</dt><dd><b>{inr(p.totalPrice)}</b> <span className="muted tiny">₹{p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd</span></dd></div>
                  <div><dt>Location</dt><dd>{p.village}{p.landmark ? <span className="muted"> · {p.landmark}</span> : null}</dd></div>
                  <div><dt>Plot code</dt><dd>{p.plotCode || <span className="muted">Not added</span>}{p.hidePlotCode && p.plotCode ? <span className="muted tiny"> (private)</span> : null}</dd></div>
                  <div><dt>{st.key === "sold" ? "Sold on" : "Posted"}</dt><dd>{day(st.key === "sold" ? p.soldAt : p.createdAt)}</dd></div>
                  <div><dt>Enquiries</dt><dd>{e ? <>{e.n} <span className="muted tiny">· last {day(e.last)}</span></> : <span className="muted">None yet</span>}</dd></div>
                </dl>
                {st.key === "review" && <p className="tiny muted" style={{ margin: 0 }}>Our team is reviewing this listing. It goes live once approved.</p>}
                {st.key === "rejected" && <p className="tiny" style={{ margin: 0, color: "#842029" }}>This listing wasn't approved. Edit it and it goes back for review.</p>}
              </div>
              <div className="lc-act">
                <Link className="btn alt sm" to={`/plots/${p.id}`}>View</Link>
                <Link className="btn alt sm" to={`/my-listings/${p.id}/edit`}>Edit</Link>
                {st.key === "sold"
                  ? <button className="btn alt sm" disabled={busy} onClick={() => setAvailability(p, "active")}>Relist</button>
                  : (<>
                    <button className="btn alt sm" disabled={busy} onClick={() => setAvailability(p, st.key === "inactive" ? "active" : "inactive")}>{st.key === "inactive" ? "Make active" : "Make inactive"}</button>
                    <button className="btn navy sm" disabled={busy} onClick={() => setAvailability(p, "sold")}>Mark as sold</button>
                  </>)}
                <button className="btn danger sm" disabled={busy} onClick={() => remove(p)}>Delete</button>
              </div>
            </article>);
        })}
      </div>
    </>
  );
}
