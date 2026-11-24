import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errorText } from "../api";
import { Loading } from "../components/bits";
import { fmtPhone, inr, type Plot } from "../types";

export interface Enq { id: number; plotId: number; plotTitle: string; name: string; phone: string; message: string; createdAt: string }
type Res<T> = { data?: T; error?: string; reload: () => void };

export function EnquiriesPanel({ enq }: { enq: Res<Enq[]> }) {
  if (!enq.data) return <Loading error={enq.error} />;
  if (enq.data.length === 0) return <div className="panel" style={{ textAlign: "center" }}><p><b>No enquiries yet</b></p><p className="muted">When a buyer asks about one of your plots it appears here, and we email you if your email is verified.</p></div>;
  return (
          <table><thead><tr><th>When</th><th>Plot</th><th>From</th><th>Message</th><th /></tr></thead>
            <tbody>{enq.data.map((e) => (
              <tr key={e.id}>
                <td>{new Date(e.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td>
                <td><Link to={`/plots/${e.plotId}`}>{e.plotTitle}</Link></td>
                <td><b>{e.name}</b><div className="muted">{fmtPhone(e.phone.replace(/\D/g, "")) || e.phone}</div></td>
                <td>{e.message || <span className="muted">No message</span>}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <a className="btn alt sm" href={`tel:${e.phone.replace(/[^\d+]/g, "")}`}>Call</a>{" "}
                  <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${(e.phone.replace(/\D/g, "").length === 10 ? "91" : "") + e.phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Hi ${e.name}, thanks for your enquiry about "${e.plotTitle}" on SaraProps.`)}`}>WhatsApp</a></td>
              </tr>))}</tbody></table>);
}

export function ListingsPanel({ plots }: { plots: Res<Plot[]> }) {
  const { data, error, reload } = plots;
  const [err, setErr] = useState("");
  async function remove(p: Plot) {
    if (!confirm(`Delete "${p.title}"?`)) return;
    try { await api("DELETE", `/plots/${p.id}`); reload(); } catch (x) { setErr(errorText(x)); }
  }
  if (!data) return <Loading error={error} />;
  if (data.length === 0) return (
    <div className="panel" style={{ textAlign: "center" }}><p><b>No listings yet</b></p><p className="muted">Post your first plot. New listings are reviewed before they go live.</p><Link className="btn" to="/post">Post property</Link></div>);
  return (
    <>{err && <div className="alert">{err}</div>}
        <table>
          <thead><tr><th>Title</th><th>Village</th><th>Price</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map((p) => (
            <tr key={p.id}>
              <td><Link to={`/plots/${p.id}`}>{p.title}</Link></td><td>{p.village}</td><td>{inr(p.totalPrice)}</td>
              <td><span className={`pill ${p.status}`}>{p.status}</span></td>
              <td style={{ whiteSpace: "nowrap" }}>
                <Link className="btn alt sm" to={`/my-listings/${p.id}/edit`}>Edit</Link>{" "}
                <button className="btn danger sm" onClick={() => remove(p)}>Delete</button></td>
            </tr>))}</tbody>
        </table></>
  );
}
