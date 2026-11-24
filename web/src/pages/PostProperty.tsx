import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { api, errorText, useGet } from "../api";
import { Loading } from "../components/bits";
import { PhotoManager, PhotoPicker, uploadAll } from "../components/photos";
import { APPROVALS, DOC_KEYS, DOC_LABELS, FACINGS, type ApcrdaResult, type DocKey, type Plot, type PlotInput } from "../types";

const num = (s: FormDataEntryValue | null) => (s === null || s === "" ? null : Number(s));

function PlotForm({ initial, onSave, label, withPhotos, prefillCode }: {
  initial?: Plot; onSave: (d: PlotInput, files: File[]) => Promise<void>; label: string; withPhotos?: boolean; prefillCode?: string;
}) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const apcrda = useGet<{ enabled: boolean }>("/apcrda/status");
  const [fetchMsg, setFetchMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fetching, setFetching] = useState(false);

  // Fields filled automatically from APCRDA. A value the seller typed themselves is never overwritten.
  const autoFilled = useRef<Record<string, string>>({});
  const lastLookup = useRef("");
  const prefilled = useRef(false);
  const facingTouched = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const setField = (name: string, value: string | number) => {
    const el = formRef.current?.elements.namedItem(name) as HTMLInputElement | null;
    if (!el) return;
    if (el.value.trim() === "" || el.value === autoFilled.current[name]) {
      el.value = String(value);
      autoFilled.current[name] = String(value);
    }
  };

  async function fetchOfficial(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code || code === lastLookup.current) return;
    lastLookup.current = code;
    setFetching(true); setFetchMsg(null);
    try {
      const { plot: p } = await api<ApcrdaResult>("GET", `/apcrda/${encodeURIComponent(code)}`);
      if (lastLookup.current !== code) return; // the seller has typed a different code since
      const codeEl = formRef.current?.elements.namedItem("plotCode") as HTMLInputElement | null;
      if (codeEl) codeEl.value = p.plotCode;
      if (p.village) setField("village", p.village);
      if (p.allottedSqYd) setField("sizeSqYd", Math.round(p.allottedSqYd));
      if (p.center) { setField("lat", p.center.lat.toFixed(6)); setField("lng", p.center.lng.toFixed(6)); }
      const facingEl = formRef.current?.elements.namedItem("facing") as HTMLSelectElement | null;
      if (facingEl && p.suggestedFacing && !facingTouched.current) facingEl.value = p.suggestedFacing;
      const near = p.allocations.find((a) => a.distanceM <= 1000);
      if (near) setField("landmark", `Near ${near.name}`);
      if (p.allottedSqYd && p.village) setField("title", `${Math.round(p.allottedSqYd)} sq.yd plot in ${p.village}`);
      setFetchMsg({ ok: true, text: `Found in APCRDA records: ${p.village ?? "—"} · ${p.allottedSqYd ?? "?"} sq.yd${p.category ? ` · ${p.category}` : ""}. We filled in the village, size, map pin${p.suggestedFacing ? `, facing (${p.suggestedFacing})` : ""} and nearest landmark. Please check them before you submit.` });
    } catch (x) {
      lastLookup.current = ""; // allow trying again
      setFetchMsg({ ok: false, text: errorText(x) });
    }
    setFetching(false);
  }
  // Arriving from the Plot Code page with ?code=: fill the form from APCRDA, then put the cursor on the price.
  useEffect(() => {
    if (!prefillCode || prefilled.current || !apcrda.data?.enabled) return;
    prefilled.current = true;
    void fetchOfficial(prefillCode).then(() => document.getElementById("pf-price")?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillCode, apcrda.data]);

  // Looks like 13-535-2974-11-C18. Looking up starts as soon as a full code is typed or pasted.
  const looksComplete = (c: string) => /^\d{2}-\d{3,4}-\d{3,4}-\d{1,3}-[A-Za-z]\d{1,3}$/.test(c.trim());
  const onCodeChange = (value: string) => {
    clearTimeout(timer.current);
    if (!apcrda.data?.enabled) return;
    if (!looksComplete(value)) { setFetchMsg(null); return; }
    timer.current = setTimeout(() => void fetchOfficial(value), 500);
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    const docs: Partial<Record<DocKey, boolean>> = {};
    DOC_KEYS.forEach((k) => { if (fd.get("doc-" + k)) docs[k] = true; });
    setBusy(true); setErr("");
    try {
      await onSave({
        title: s("title"), plotCode: s("plotCode"), village: s("village"), type: s("type") as PlotInput["type"], facing: s("facing"),
        sizeSqYd: Number(fd.get("sizeSqYd")), pricePerSqYd: Number(fd.get("pricePerSqYd")),
        landmark: s("landmark"), lat: num(fd.get("lat")), lng: num(fd.get("lng")), description: s("description"),
        approvalAuthority: s("approvalAuthority"), approvalNumber: s("approvalNumber"), docs,
      }, files);
    } catch (x) { setErr(errorText(x)); setBusy(false); }
  }

  return (
    <form className="stack" onSubmit={submit} ref={formRef}>
      <div><label htmlFor="pf-title">Title</label><input id="pf-title" name="title" required minLength={3} maxLength={120} defaultValue={initial?.title} /></div>
      <div><label htmlFor="pf-code">Plot code {apcrda.data?.enabled ? "(we fill in the details from APCRDA)" : "(optional)"}</label>
        <input id="pf-code" name="plotCode" maxLength={40} defaultValue={initial?.plotCode ?? prefillCode} placeholder="13-535-2974-11-C18" autoCapitalize="characters"
          onChange={(e) => onCodeChange(e.target.value)} onBlur={(e) => { if (apcrda.data?.enabled && e.target.value.trim()) void fetchOfficial(e.target.value); }} />
        {fetching && <p className="muted" style={{ marginTop: 6 }}>Looking up the plot…</p>}
        {fetchMsg && <div className={"alert" + (fetchMsg.ok ? " ok" : "")} role="status" style={{ marginTop: 8 }}>{fetchMsg.text}</div>}
      </div>
      <div><label htmlFor="pf-vil">Village / location</label><input id="pf-vil" name="village" required minLength={2} maxLength={60} defaultValue={initial?.village} /></div>
      <div className="filters">
        <div><label htmlFor="pf-type">Type</label><select id="pf-type" name="type" defaultValue={initial?.type ?? "Residential"}><option>Residential</option><option>Commercial</option></select></div>
        <div><label htmlFor="pf-face">Facing</label><select id="pf-face" name="facing" defaultValue={initial?.facing ?? "East"} onChange={() => { facingTouched.current = true; }}>{FACINGS.map((f) => <option key={f}>{f}</option>)}</select></div>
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

      <div className="filters">
        <div><label htmlFor="pf-appr">Approved by</label>
          <select id="pf-appr" name="approvalAuthority" defaultValue={initial?.approvalAuthority ?? ""}>{APPROVALS.map((a) => <option key={a} value={a}>{a || "Not approved / not sure"}</option>)}</select></div>
        <div><label htmlFor="pf-aprn">Approval / LP number</label><input id="pf-aprn" name="approvalNumber" maxLength={40} defaultValue={initial?.approvalNumber} /></div>
      </div>
      <fieldset className="docs">
        <legend>Documents you have</legend>
        {DOC_KEYS.map((k) => (
          <label key={k} className="checkrow"><input type="checkbox" name={"doc-" + k} defaultChecked={!!initial?.docs[k]} /> {DOC_LABELS[k]}</label>))}
        <p className="muted">Tick only what you can show. Our team checks documents before marking them verified, and false claims can get a listing removed.</p>
      </fieldset>

      <div><label htmlFor="pf-desc">Description</label><textarea id="pf-desc" name="description" rows={4} maxLength={2000} defaultValue={initial?.description} /></div>
      {withPhotos && <PhotoPicker files={files} onChange={setFiles} />}
      {err && <div className="alert" role="alert">{err}</div>}
      <button className="btn" disabled={busy}>{busy ? "Saving…" : label}</button>
    </form>
  );
}

export function PostProperty() {
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const { user } = useAuth();
  const needs = user && user.role !== "admin"
    ? !user.phone ? "Add your mobile number before posting, so buyers and our team can reach you."
      : !user.emailVerified && !user.phoneVerified ? "Verify your WhatsApp number or your email address before posting. Either one is enough." : "" : "";
  if (needs) {
    return (
      <section><div className="wrap"><div className="narrow">
        <h1>Post property</h1>
        <div className="alert">{needs}</div>
        <p style={{ marginTop: 16 }}><Link className="btn" to="/account">Go to your account</Link></p>
      </div></div></section>
    );
  }
  return (
    <section><div className="wrap"><div className="narrow">
      <h1>Post property</h1>
      <p className="muted">New listings are reviewed before they appear publicly.</p>
      <PlotForm label="Submit for review" withPhotos prefillCode={sp.get("code") ?? undefined} onSave={async (d, files) => {
        const created = await api<Plot>("POST", "/plots", d);
        const failures = files.length ? await uploadAll(created.id, files) : [];
        if (failures.length) {
          navigate(`/my-listings/${created.id}/edit`, { state: { notice: `Your listing was saved, but ${failures.length} photo(s) did not upload: ${failures[0]} You can add them below.` } });
        } else navigate("/my-listings");
      }} />
    </div></div></section>
  );
}

export function EditProperty() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const { data, error, reload } = useGet<Plot>(`/plots/${id}`);
  return (
    <section><div className="wrap"><div className="narrow">
      <h1>Edit listing</h1>
      <p className="muted">Saving changes sends the listing back for review.</p>
      {notice && <div className="alert" role="status">{notice}</div>}
      {data ? (<>
        <div style={{ textAlign: "left", marginBottom: 16 }}><PhotoManager plotId={data.id} ids={data.photoIds ?? []} onChange={reload} /></div>
        <PlotForm initial={data} label="Save changes" onSave={async (d) => { await api("PUT", `/plots/${id}`, d); navigate("/my-listings"); }} />
      </>) : <Loading error={error} />}
    </div></div></section>
  );
}
