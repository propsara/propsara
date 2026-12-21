import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errorText, useGet } from "../api";
import { Loading } from "../components/bits";
import PosterInfo from "../components/PosterInfo";
import { fmtPhone, inr, type Plot, type Status } from "../types";

interface Stats { pending: number; approved: number; users: number; enquiries: number; requirements: number; alerts: number; apcrdaPictures: number; apcrdaMegabytes: number;
  apcrdaCopy: { copiedAt: string | null; plots: number; codes: number; lastSync: { ok: boolean; finishedAt: string | null; error: string | null } | null } }
interface AlertRow { id: number; kind: string; note: string; searchName: string; phone: string; userName: string; plot: { id: number; title: string; village: string; sizeSqYd: number; totalPrice: number } }
interface Enquiry { id: number; plotId: number | null; plotTitle: string | null; name: string; phone: string; message: string; createdAt: string }
interface Req { id: number; name: string; phone: string; email: string; requirement: string; budgetMax: number | null; createdAt: string }
type Tab = "pending" | "approved" | "rejected" | "enquiries" | "requirements" | "alerts" | "users";
interface AdminUser { accountType: "dealer" | "owner"; id: number; name: string; email: string; role: string; emailVerified: boolean; phone: string; phoneVerified: boolean; createdAt: string }
interface WaPending { userId: number; name: string; phone: string; code: string; requestedAt: string }

const date = (s: string) => new Date(s).toLocaleString();

export default function Admin() {
  const [tab, setTab] = useState<Tab>("pending");
  const [err, setErr] = useState("");
  const stats = useGet<Stats>("/admin/stats");
  const isPlots = tab === "pending" || tab === "approved" || tab === "rejected";
  const plots = useGet<Plot[]>(isPlots ? `/admin/plots?status=${tab}` : null);
  const enquiries = useGet<Enquiry[]>(tab === "enquiries" ? "/admin/enquiries" : null);
  const reqs = useGet<Req[]>(tab === "requirements" ? "/admin/requirements" : null);
  const alerts = useGet<AlertRow[]>(tab === "alerts" ? "/admin/alerts" : null);
  const users = useGet<AdminUser[]>(tab === "users" ? "/admin/users" : null);
  const waPending = useGet<WaPending[]>(tab === "users" ? "/admin/phone-verifications" : null);

  async function setStatus(p: Plot, status: Status) {
    try { await api("PATCH", `/admin/plots/${p.id}/status`, { status }); plots.reload(); stats.reload(); }
    catch (x) { setErr(errorText(x)); }
  }

  async function setUserFlag(id: number, what: "email-verified" | "phone-verified", verified: boolean) {
    try { await api("PATCH", `/admin/users/${id}/${what}`, { verified }); users.reload(); waPending.reload(); }
    catch (x) { setErr(errorText(x)); }
  }
  async function markSent(a: AlertRow) {
    try { await api("PATCH", `/admin/alerts/${a.id}/sent`); alerts.reload(); stats.reload(); } catch (x) { setErr(errorText(x)); }
  }
  const waText = (a: AlertRow) =>
    a.kind === "drop"
      ? `Hi ${a.userName}, good news: the price of a plot matching your "${a.searchName}" search just dropped. ${a.plot.title}, ${a.plot.village} (${a.plot.sizeSqYd} sq.yd, now ${inr(a.plot.totalPrice)}). ${a.note}. ${window.location.origin}/plots/${a.plot.id}`
      : `Hi ${a.userName}, a new plot matching your "${a.searchName}" search is on PropSara: ${a.plot.title}, ${a.plot.village} (${a.plot.sizeSqYd} sq.yd, ${inr(a.plot.totalPrice)}). ${window.location.origin}/plots/${a.plot.id}`;

  const tabs: [Tab, string][] = [["pending", `Pending (${stats.data?.pending ?? "…"})`], ["approved", `Approved (${stats.data?.approved ?? "…"})`],
    ["rejected", "Rejected"], ["enquiries", `Enquiries (${stats.data?.enquiries ?? "…"})`], ["requirements", `Requirements (${stats.data?.requirements ?? "…"})`], ["alerts", `WhatsApp alerts (${stats.data?.alerts ?? "…"})`], ["users", "Users"]];

  return (
    <section><div className="wrap">
      <h1>Admin</h1>
      {stats.data && <ApcrdaCopyStatus s={stats.data} />}
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={"chip" + (tab === k ? " on" : "")} onClick={() => setTab(k)}>{l}</button>)}</div>
      {err && <div className="alert">{err}</div>}

      {isPlots && (!plots.data ? <Loading error={plots.error} /> : plots.data.length === 0 ? <p className="muted">Nothing here.</p> : (
        <table className="plots-admin"><thead><tr><th>Listing</th><th>Details</th><th>Posted by</th><th>Price</th><th /></tr></thead>
          <tbody>{plots.data.map((p) => (
            <tr key={p.id}>
              <td><Link to={`/plots/${p.id}`}><b>{p.title}</b></Link><div className="muted">{p.plotCode || "No plot code"}</div><div className="muted">{date(p.createdAt)}</div></td>
              <td>
                <div>{p.type} · {p.sizeSqYd} sq.yd · {p.facing} facing</div>
                <div className="muted">{p.village}{p.landmark ? `, ${p.landmark}` : ""}</div>
                <div className="muted">{p.approvalAuthority ? `${p.approvalAuthority}${p.approvalNumber ? " " + p.approvalNumber : ""}` : "No approval stated"}{Object.values(p.docs ?? {}).some(Boolean) ? ` · docs: ${Object.entries(p.docs ?? {}).filter(([, v]) => v).length} declared` : ""}</div>
                <div className="muted">{p.verifiedOwner || p.verifiedApproval ? "Partly verified" : "Nothing verified yet"}</div>
              </td>
              <td><PosterInfo poster={p.poster} plot={p} compact /></td>
              <td><b>{inr(p.totalPrice)}</b><div className="muted">₹{p.pricePerSqYd.toLocaleString("en-IN")}/sq.yd</div></td>
              <td style={{ whiteSpace: "nowrap" }}>
                <Link className="btn alt sm" to={`/plots/${p.id}`}>Review</Link>{" "}
                {p.status !== "approved" && <button className="btn sm" onClick={() => setStatus(p, "approved")}>Approve</button>}{" "}
                {p.status !== "rejected" && <button className="btn danger sm" onClick={() => setStatus(p, "rejected")}>Reject</button>}</td>
            </tr>))}</tbody></table>))}

      {tab === "enquiries" && (!enquiries.data ? <Loading error={enquiries.error} /> : enquiries.data.length === 0 ? <p className="muted">No enquiries yet.</p> : (
        <table><thead><tr><th>When</th><th>Name</th><th>Phone</th><th>Plot</th><th>Message</th></tr></thead>
          <tbody>{enquiries.data.map((e) => (
            <tr key={e.id}><td>{date(e.createdAt)}</td><td>{e.name}</td><td><a href={`tel:${e.phone}`}>{e.phone}</a></td>
              <td>{e.plotId ? <Link to={`/plots/${e.plotId}`}>{e.plotTitle}</Link> : "General"}</td><td>{e.message}</td></tr>))}</tbody></table>))}

      {tab === "alerts" && (!alerts.data ? <Loading error={alerts.error} /> : alerts.data.length === 0 ? <p className="muted">No alerts waiting. They appear when an approved plot matches a saved search.</p> : (<>
        <p className="muted">Open WhatsApp with the message ready, send it, then tap "Mark sent".</p>
        <table><thead><tr><th>Customer</th><th>Search</th><th>Plot</th><th /></tr></thead>
          <tbody>{alerts.data.map((a) => (
            <tr key={a.id}><td>{a.userName}<div className="muted">+{a.phone}</div></td><td>{a.searchName}{a.kind === "drop" && <div><span className="pill pending">price drop</span> <span className="muted">{a.note}</span></div>}</td>
              <td><Link to={`/plots/${a.plot.id}`}>{a.plot.title}</Link><div className="muted">{a.plot.village} · {inr(a.plot.totalPrice)}</div></td>
              <td style={{ whiteSpace: "nowrap" }}>
                <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${a.phone}?text=${encodeURIComponent(waText(a))}`}>Send on WhatsApp</a>{" "}
                <button className="btn alt sm" onClick={() => markSent(a)}>Mark sent</button></td></tr>))}</tbody></table></>))}

      {tab === "users" && (<>
        {waPending.data && waPending.data.length > 0 && (
          <div className="panel" style={{ marginBottom: 16 }}>
            <h3>Waiting for WhatsApp verification</h3>
            <p className="muted">If you receive a WhatsApp message from the number with the code, tap "Confirm". If the webhook is connected this happens automatically.</p>
            <table><thead><tr><th>Person</th><th>Number</th><th>Code to look for</th><th /></tr></thead>
              <tbody>{waPending.data.map((w) => (
                <tr key={w.userId}><td>{w.name}</td><td>{fmtPhone(w.phone)}</td><td><b>{w.code}</b></td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${w.phone}`}>Open chat</a>{" "}
                    <button className="btn sm" onClick={() => setUserFlag(w.userId, "phone-verified", true)}>Confirm</button></td></tr>))}</tbody></table>
          </div>)}
        {!users.data ? <Loading error={users.error} /> : (
          <table><thead><tr><th>Person</th><th>Email</th><th>Mobile</th><th>Joined</th></tr></thead>
            <tbody>{users.data.map((u) => (
              <tr key={u.id}>
                <td>{u.name}{u.role === "admin" ? <span className="pill" style={{ marginLeft: 6 }}>admin</span> : <div className="muted">{u.accountType === "owner" ? "Owner" : "Dealer"}</div>}</td>
                <td>{u.email ? <a href={`mailto:${u.email}`}>{u.email}</a> : <span className="muted">no email</span>}<div>
                  <span className={"pill " + (u.emailVerified ? "approved" : "pending")}>{u.emailVerified ? "verified" : "not verified"}</span>
                  {u.role !== "admin" && <> <button className="link" onClick={() => setUserFlag(u.id, "email-verified", !u.emailVerified)}>{u.emailVerified ? "undo" : "mark verified"}</button></>}</div></td>
                <td>{u.phone ? (<><a href={`tel:+${u.phone}`}>{fmtPhone(u.phone)}</a> · <a href={`https://wa.me/${u.phone}`} target="_blank" rel="noopener noreferrer">WhatsApp</a><div>
                  <span className={"pill " + (u.phoneVerified ? "approved" : "pending")}>{u.phoneVerified ? "verified" : "not verified"}</span>
                  {u.role !== "admin" && <> <button className="link" onClick={() => setUserFlag(u.id, "phone-verified", !u.phoneVerified)}>{u.phoneVerified ? "undo" : "mark verified"}</button></>}</div></>) : <span className="muted">none</span>}</td>
                <td>{date(u.createdAt)}</td></tr>))}</tbody></table>)}
      </>)}

      {tab === "requirements" && (!reqs.data ? <Loading error={reqs.error} /> : reqs.data.length === 0 ? <p className="muted">No buyer requirements yet.</p> : (
        <table><thead><tr><th>When</th><th>Name</th><th>Contact</th><th>Budget</th><th>Requirement</th></tr></thead>
          <tbody>{reqs.data.map((r) => (
            <tr key={r.id}><td>{date(r.createdAt)}</td><td>{r.name}</td><td><a href={`tel:${r.phone}`}>{r.phone}</a><div className="muted">{r.email}</div></td>
              <td>{r.budgetMax ? inr(r.budgetMax) : "—"}</td><td>{r.requirement}</td></tr>))}</tbody></table>))}
    </div></section>
  );
}

/** The copy of APCRDA's LPS layers that lookups, pictures and map tiles use (spec 2026-12-15-apcrda-local-copy, R6.4). Refreshed with `npm run lps:sync`. */
function ApcrdaCopyStatus({ s }: { s: Stats }) {
  const c = s.apcrdaCopy, last = c.lastSync;
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");
  return (
    <div className="muted" style={{ marginBottom: 12 }}>
      <div>{c.copiedAt ? <>APCRDA copy of {when(c.copiedAt)}: {c.plots.toLocaleString("en-IN")} plots, {c.codes.toLocaleString("en-IN")} with a plot code.</> : <>No copy of APCRDA's LPS layers yet, so plot lookups, pictures and the map overlay are off. Run <code>npm run lps:sync</code>.</>}
        {" "}Pictures stored: {s.apcrdaPictures} ({s.apcrdaMegabytes} MB).</div>
      {last && !last.ok && <div className="alert" style={{ marginTop: 6 }}>Last sync{last.finishedAt ? ` (${when(last.finishedAt)})` : " (still running or stopped)"} did not replace the copy{last.error ? `: ${last.error.split("\n")[0]}` : "."}</div>}
    </div>
  );
}
