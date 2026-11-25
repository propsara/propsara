import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errorText, photoUrl } from "../api";
import { Loading } from "../components/bits";
import Icon from "../components/Icon";
import PlotArt from "../components/PlotArt";
import { DropTag, FairChip } from "../components/Pricing";
import { fmtPhone, inr, type Plot } from "../types";
import { T } from "../i18n";

export type EnqStatus = "new" | "contacted" | "visit" | "closed";
export interface Enq { id: number; plotId: number; plotTitle: string; name: string; phone: string; message: string; createdAt: string; status: EnqStatus; note: string; source?: "enquiry" | "view" }
type Res<T> = { data?: T; error?: string; reload: () => void };

const digits = (s: string) => s.replace(/\D/g, "");
const waNumber = (s: string) => (digits(s).length === 10 ? "91" : "") + digits(s);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });


const ENQ_STATUS: [EnqStatus, string][] = [["new", "New"], ["contacted", "Contacted"], ["visit", "Visit booked"], ["closed", "Closed"]];

function EnquiryCard({ e, onChanged }: { e: Enq; onChanged: () => void }) {
  const [note, setNote] = useState(e.note);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save(patch: { status?: EnqStatus; note?: string }) {
    setBusy(true); setErr("");
    try { await api("PATCH", `/my/enquiries/${e.id}`, patch); onChanged(); } catch (x) { setErr(errorText(x)); }
    setBusy(false);
  }
  return (
    <li className="enq">
      <div className="enq-row">
        <span className="enq-ico" aria-hidden="true">{(e.name.trim()[0] || "?").toUpperCase()}</span>
        <div className="enq-who"><b>{e.name}</b><span className="muted tiny">{e.source === "view" ? "Viewed your number · " : ""}{when(e.createdAt)}</span></div>
        <select className="enq-sel" value={e.status} disabled={busy} aria-label="Follow-up status" onChange={(x) => void save({ status: x.target.value as EnqStatus })}>
          {ENQ_STATUS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
      <div className="enq-bubble">
        <p className={e.message ? "enq-msg" : "enq-msg muted"}>{e.message || (e.source === "view" ? "Viewed your number. No message yet." : "No message")}</p>
        <Link className="enq-plot" to={`/plots/${e.plotId}`}><Icon name="pin" size={13} /> {e.plotTitle}</Link>
      </div>
      <label className="enq-note">
        <span><T>Note</T></span>
        <textarea rows={2} maxLength={1000} value={note} onChange={(x) => setNote(x.target.value)} onBlur={() => note !== e.note && void save({ note })} placeholder="Add a private note…" />
      </label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="enq-foot">
        <a className="btn alt sm" href={`tel:${e.phone.replace(/[^\d+]/g, "")}`}><Icon name="phone" size={15} /> <T>Call</T></a>
        <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${waNumber(e.phone)}?text=${encodeURIComponent(`Hi ${e.name}, thanks for your interest in "${e.plotTitle}" on SaraProps.`)}`}><Icon name="whatsapp" size={15} /> WhatsApp</a>
      </div>
    </li>
  );
}

/** A "not found" answer just means there are no records yet, so it shows the friendly empty state, not a red error. */
const noRecords = (error?: string) => !!error && /not found/i.test(error);

export function EnquiriesPanel({ enq }: { enq: Res<Enq[]> }) {
  const [filter, setFilter] = useState<"all" | EnqStatus>("all");
  const none = noRecords(enq.error);
  if (!enq.data && !none) return <Loading error={enq.error} />;
  if (none || enq.data!.length === 0) return (
    <div className="empty info" role="status"><b><T>No enquiries found</T></b><p className="muted">When a buyer asks about one of your plots it appears here, and we email you if your email is verified.</p></div>);
  const list = enq.data!;
  const n = (k: EnqStatus) => list.filter((e) => e.status === k).length;
  const shown = filter === "all" ? list : list.filter((e) => e.status === filter);
  return (
    <>
      <div className="chips" style={{ marginBottom: 16 }} role="group" aria-label="Filter enquiries">
        <button type="button" className={"chip" + (filter === "all" ? " on" : "")} onClick={() => setFilter("all")}>All ({list.length})</button>
        {ENQ_STATUS.map(([k, label]) => <button key={k} type="button" className={"chip" + (filter === k ? " on" : "")} onClick={() => setFilter(k)}>{label} ({n(k)})</button>)}
      </div>
      {shown.length === 0 ? <p className="muted">Nothing here.</p> : <ul className="enq-list">{shown.map((e) => <EnquiryCard key={e.id} e={e} onChanged={enq.reload} />)}</ul>}
    </>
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
/** The one most useful thing a seller can still add to a listing, or "" when it is complete. */
function tip(p: Plot): string {
  if (p.photoCount === 0) return "Listings with photos get noticed first. Add a photo.";
  if (p.photoCount < 3) return `Add ${3 - p.photoCount} more photo${3 - p.photoCount === 1 ? "" : "s"} so buyers can see the plot.`;
  if (!p.plotCode) return "Add the APCRDA plot code so buyers can trust the details.";
  if (p.description.trim().length < 60) return "Add a short description: roads, corner plot, distance to the main road.";
  if (!Object.keys(p.docs ?? {}).length) return "Tick the documents you have. Buyers ask for them.";
  return "";
}
/** When a listing can next be moved to the top, or null if it can be now. Once every 7 days. */
function bumpAvailable(p: Plot): string | null {
  const next = new Date(p.bumpedAt ?? p.createdAt).getTime() + 7 * 86_400_000;
  return Date.now() < next ? new Date(next).toISOString() : null;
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
  async function bump(p: Plot) {
    setBusyId(p.id); setErr("");
    try { await api("POST", `/plots/${p.id}/bump`, {}); reload(); } catch (x) { setErr(errorText(x)); }
    setBusyId(null);
  }
  const none = noRecords(error);
  if (!data && !none) return <Loading error={error} />;
  if (none || data!.length === 0) return (
    <div className="empty info" role="status"><b><T>No listings found</T></b><p className="muted">Post your first plot. New listings are reviewed before they go live.</p><Link className="btn" to="/post"><T>Post property</T></Link></div>);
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
                <span className={`pill ${st.key}`}><T>{st.label}</T></span>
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
                  <div><dt><T>Price</T></dt><dd><b>{inr(p.totalPrice)}</b> <span className="muted tiny">₹{p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd</span></dd></div>
                  <div><dt><T>Location</T></dt><dd>{p.village}{p.landmark ? <span className="muted"> · {p.landmark}</span> : null}</dd></div>
                  <div><dt><T>Plot code</T></dt><dd>{p.plotCode || <span className="muted">Not added</span>}{p.hidePlotCode && p.plotCode ? <span className="muted tiny"> (private)</span> : null}</dd></div>
                  <div><dt>{st.key === "sold" ? "Sold on" : "Posted"}</dt><dd>{day(st.key === "sold" ? p.soldAt : p.createdAt)}</dd></div>
                  {st.key !== "review" && st.key !== "rejected" && <div><dt><T>Views</T></dt><dd>{p.views ?? 0}</dd></div>}
                  <div><dt><T>Enquiries</T></dt><dd>{e ? <>{e.n} <span className="muted tiny">· last {day(e.last)}</span></> : <span className="muted">None yet</span>}</dd></div>
                </dl>
                {st.key === "live" && tip(p) && <p className="lc-tip"><span aria-hidden="true">💡</span> {tip(p)} <Link to={`/my-listings/${p.id}/edit`}><T>Edit listing</T></Link></p>}
                {st.key === "review" && <p className="tiny muted" style={{ margin: 0 }}>Our team is reviewing this listing. It goes live once approved.</p>}
                {st.key === "rejected" && <p className="tiny" style={{ margin: 0, color: "#842029" }}>This listing wasn't approved. Edit it and it goes back for review.</p>}
              </div>
              <div className="lc-act">
                <Link className="btn alt sm" to={`/plots/${p.id}`}><T>View</T></Link>
                <Link className="btn alt sm" to={`/my-listings/${p.id}/edit`}><T>Edit</T></Link>
                {st.key === "sold"
                  ? <button className="btn alt sm" disabled={busy} onClick={() => setAvailability(p, "active")}><T>Relist</T></button>
                  : (<>
                    {st.key === "live" && (() => { const next = bumpAvailable(p); return <button className="btn alt sm" disabled={busy || !!next} title={next ? `Available again on ${day(next)}` : "Show this listing at the top of the newest plots"} onClick={() => bump(p)}>↑ Move to top</button>; })()}
                    <button className="btn alt sm" disabled={busy} onClick={() => setAvailability(p, st.key === "inactive" ? "active" : "inactive")}>{st.key === "inactive" ? "Make active" : "Make inactive"}</button>
                    <button className="btn navy sm" disabled={busy} onClick={() => setAvailability(p, "sold")}><T>Mark as sold</T></button>
                  </>)}
                <button className="btn danger sm" disabled={busy} onClick={() => remove(p)}><T>Delete</T></button>
              </div>
            </article>);
        })}
      </div>
    </>
  );
}
