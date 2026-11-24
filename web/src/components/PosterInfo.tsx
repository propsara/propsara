import { api, errorText } from "../api";
import { useState } from "react";
import Icon from "./Icon";
import { fmtPhone, type Plot, type Poster } from "../types";

const date = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Admin only: who posted a listing, how to reach them, and what has been verified, so the admin can call and check before approving. */
export default function PosterInfo({ poster, plot, compact = false, onChanged }: { poster: Poster | null | undefined; plot: Pick<Plot, "title" | "village" | "plotCode" | "id">; compact?: boolean; onChanged?: () => void }) {
  const [err, setErr] = useState("");
  if (poster === undefined) return compact ? <span className="muted">—</span> : null; // an API that predates this field
  if (!poster) return <span className="muted">Added by the team</span>;
  const wa = poster.phone ? `https://wa.me/${poster.phone}?text=${encodeURIComponent(`Hi ${poster.name}, this is SaraProps about your plot listing ${plot.plotCode || "#" + plot.id} (${plot.title}, ${plot.village}).`)}` : "";
  async function mark(what: "phone-verified" | "email-verified", verified: boolean) {
    try { await api("PATCH", `/admin/users/${poster!.id}/${what}`, { verified }); setErr(""); onChanged?.(); }
    catch (e) { setErr(errorText(e)); }
  }
  return (
    <div className={"poster" + (compact ? " compact" : "")}>
      <div><b>{poster.name}</b>{poster.role === "admin" ? <span className="pill approved" style={{ marginLeft: 6 }}>admin</span> : <span className="pill" style={{ marginLeft: 6 }}>{poster.accountType === "owner" ? "Owner" : "Dealer"}</span>}</div>
      <div className="poster-line">
        {poster.phone ? <a href={`tel:+${poster.phone}`}><Icon name="phone" size={14} /> {fmtPhone(poster.phone)}</a> : <span className="muted">No phone</span>}
        <span className={"pill " + (poster.phoneVerified ? "approved" : "pending")}>{poster.phoneVerified ? "phone verified" : "phone not verified"}</span>
      </div>
      {poster.email && <div className="poster-line"><a href={`mailto:${poster.email}`}><Icon name="mail" size={14} /> {poster.email}</a>
        <span className={"pill " + (poster.emailVerified ? "approved" : "pending")}>{poster.emailVerified ? "email verified" : "email not verified"}</span></div>}
      <div className="poster-actions">
        {poster.phone && <a className="btn alt sm" href={`tel:+${poster.phone}`}><Icon name="phone" size={14} /> Call</a>}
        {wa && <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={wa}><Icon name="whatsapp" size={14} /> WhatsApp</a>}
        {poster.email && <a className="btn alt sm" href={`mailto:${poster.email}`}><Icon name="mail" size={14} /> Email</a>}
        {!compact && poster.role !== "admin" && <button type="button" className="btn alt sm" onClick={() => mark("phone-verified", !poster.phoneVerified)}>{poster.phoneVerified ? "Undo phone verification" : "Mark phone verified"}</button>}
      </div>
      {!compact && <p className="muted tiny" style={{ margin: "8px 0 0" }}>Member since {date(poster.joinedAt)} · {poster.listings} listing{poster.listings === 1 ? "" : "s"} ({poster.liveListings} live)</p>}
      {err && <div className="alert" role="alert">{err}</div>}
    </div>
  );
}
