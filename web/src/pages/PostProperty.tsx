import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, errorText, useGet } from "../api";
import { Loading } from "../components/bits";
import { FACINGS, type Plot, type PlotInput } from "../types";

const num = (s: FormDataEntryValue | null) => (s === null || s === "" ? null : Number(s));

function PlotForm({ initial, onSave, label }: { initial?: Plot; onSave: (d: PlotInput) => Promise<void>; label: string }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    setBusy(true); setErr("");
    try {
      await onSave({
        title: s("title"), plotCode: s("plotCode"), village: s("village"), type: s("type") as PlotInput["type"], facing: s("facing"),
        sizeSqYd: Number(fd.get("sizeSqYd")), pricePerSqYd: Number(fd.get("pricePerSqYd")),
        landmark: s("landmark"), lat: num(fd.get("lat")), lng: num(fd.get("lng")), description: s("description"),
      });
    } catch (x) { setErr(errorText(x)); setBusy(false); }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div><label htmlFor="pf-title">Title</label><input id="pf-title" name="title" required minLength={3} maxLength={120} defaultValue={initial?.title} /></div>
      <div><label htmlFor="pf-code">Plot code (optional)</label><input id="pf-code" name="plotCode" maxLength={40} defaultValue={initial?.plotCode} /></div>
      <div><label htmlFor="pf-vil">Village / location</label><input id="pf-vil" name="village" required minLength={2} maxLength={60} defaultValue={initial?.village} /></div>
      <div className="filters">
        <div><label htmlFor="pf-type">Type</label><select id="pf-type" name="type" defaultValue={initial?.type ?? "Residential"}><option>Residential</option><option>Commercial</option></select></div>
        <div><label htmlFor="pf-face">Facing</label><select id="pf-face" name="facing" defaultValue={initial?.facing ?? "East"}>{FACINGS.map((f) => <option key={f}>{f}</option>)}</select></div>
      </div>
      <div className="filters">
        <div><label htmlFor="pf-size">Size (sq.yd)</label><input id="pf-size" name="sizeSqYd" type="number" required min={10} defaultValue={initial?.sizeSqYd} /></div>
        <div><label htmlFor="pf-price">Price per sq.yd (₹)</label><input id="pf-price" name="pricePerSqYd" type="number" required min={1} defaultValue={initial?.pricePerSqYd} /></div>
      </div>
      <div><label htmlFor="pf-land">Nearest landmark</label><input id="pf-land" name="landmark" maxLength={80} defaultValue={initial?.landmark} /></div>
      <div className="filters">
        <div><label htmlFor="pf-lat">Latitude (optional)</label><input id="pf-lat" name="lat" type="number" step="any" min={-90} max={90} defaultValue={initial?.lat ?? ""} /></div>
        <div><label htmlFor="pf-lng">Longitude (optional)</label><input id="pf-lng" name="lng" type="number" step="any" min={-180} max={180} defaultValue={initial?.lng ?? ""} /></div>
      </div>
      <div><label htmlFor="pf-desc">Description</label><textarea id="pf-desc" name="description" rows={4} maxLength={2000} defaultValue={initial?.description} /></div>
      {err && <div className="alert" role="alert">{err}</div>}
      <button className="btn" disabled={busy}>{busy ? "Saving…" : label}</button>
    </form>
  );
}

export function PostProperty() {
  const navigate = useNavigate();
  return (
    <section><div className="wrap"><div className="narrow">
      <h1>Post property</h1>
      <p className="muted">New listings are reviewed before they appear publicly.</p>
      <PlotForm label="Submit for review" onSave={async (d) => { await api("POST", "/plots", d); navigate("/my-listings"); }} />
    </div></div></section>
  );
}

export function EditProperty() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error } = useGet<Plot>(`/plots/${id}`);
  return (
    <section><div className="wrap"><div className="narrow">
      <h1>Edit listing</h1>
      <p className="muted">Saving changes sends the listing back for review.</p>
      {data ? <PlotForm initial={data} label="Save changes" onSave={async (d) => { await api("PUT", `/plots/${id}`, d); navigate("/my-listings"); }} /> : <Loading error={error} />}
    </div></div></section>
  );
}
