import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { api, errorText, useGet } from "../api";
import { Loading } from "../components/bits";
import { PhotoManager, PhotoPicker, uploadAll } from "../components/photos";
import { APPROVALS, DOC_KEYS, DOC_LABELS, FACINGS, type ApcrdaResult, type DocKey, type Plot, type PlotInput } from "../types";

const DRAFT_KEY = "sp_post_draft";
const num = (s: FormDataEntryValue | null) => (s === null || s === "" ? null : Number(s));

function PlotForm({ initial, onSave, onCancel, label, withPhotos, photoSlot, prefillCode, note }: {
  initial?: Plot; onSave: (d: PlotInput, files: File[]) => Promise<void>; onCancel?: () => void; label: string; withPhotos?: boolean; photoSlot?: ReactNode; prefillCode?: string; note?: string;
}) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const apcrda = useGet<{ enabled: boolean }>("/apcrda/status");
  const [fetchMsg, setFetchMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [choices, setChoices] = useState<{ code: string; village: string | null }[]>([]);
  const [fetching, setFetching] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [hasCode, setHasCode] = useState(!!(initial?.plotCode ?? prefillCode));
  const [total, setTotal] = useState<number | null>(initial ? initial.sizeSqYd * initial.pricePerSqYd : null);
  // Total value shown beside the submit button, so the seller sees what buyers will see.
  const updateTotal = () => {
    const f = formRef.current; if (!f) return;
    const size = Number((f.elements.namedItem("sizeSqYd") as HTMLInputElement | null)?.value);
    const price = Number((f.elements.namedItem("pricePerSqYd") as HTMLInputElement | null)?.value);
    setTotal(size > 0 && price > 0 ? size * price : null);
  };

  // A seller who filled the form before signing in finds it filled in again when they come back.
  useEffect(() => {
    if (initial) return;
    let raw: string | null = null;
    try { raw = localStorage.getItem(DRAFT_KEY); } catch { /* optional */ }
    const f = formRef.current;
    if (!raw || !f) return;
    try {
      const d = JSON.parse(raw) as Record<string, string | boolean>;
      for (const [k, v] of Object.entries(d)) {
        const el = f.elements.namedItem(k) as HTMLInputElement | null;
        if (!el || !("value" in el)) continue;
        if (typeof v === "boolean") el.checked = v; else el.value = v;
      }
      setHasCode(!!String(d.plotCode ?? "").trim()); updateTotal();
      localStorage.removeItem(DRAFT_KEY);
    } catch { /* ignore a broken draft */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    let code = raw.trim().toUpperCase();
    if (!code || code === lastLookup.current) return;
    lastLookup.current = code;
    setFetching(true); setFetchMsg(null); setChoices([]);
    try {
      // Only the last parts of a code (like 2955-7-C18)? Find the full code(s) first.
      if (code.split("-").length < 5) {
        const { matches } = await api<{ matches: { code: string; village: string | null }[] }>("GET", `/apcrda/search?q=${encodeURIComponent(code)}`);
        if (lastLookup.current !== code) return;
        if (matches.length === 0) { setFetchMsg({ ok: false, text: "No plot found ending with that code in APCRDA records." }); setFetching(false); return; }
        if (matches.length > 1) {
          lastLookup.current = ""; // picking one runs a fresh lookup
          setChoices(matches);
          setFetchMsg({ ok: true, text: "More than one plot ends with that code. Pick yours:" });
          setFetching(false); return;
        }
        code = matches[0].code;
        lastLookup.current = code;
      }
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
      updateTotal();
      setFetchMsg({ ok: true, text: `Found in APCRDA records: ${p.village ?? "—"} · ${p.allottedSqYd != null ? Math.round(p.allottedSqYd) : "?"} sq.yd${p.category ? ` · ${p.category}` : ""}. We filled in the village, size, map pin${p.suggestedFacing ? `, facing (${p.suggestedFacing})` : ""} and nearest landmark. Please check them before you submit.` });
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

  // Looks like 13-535-2974-11-C18. Looking up starts 300 ms after a full or partial code is typed or pasted.
  const looksComplete = (c: string) => /^\d{2}-\d{3,4}-\d{3,4}-\d{1,3}-[A-Za-z]\d{1,3}$/.test(c.trim());
  // Only the last parts of a code, like 2955-7-C18 (at least three parts, so a short prefix doesn't list every plot).
  const looksPartial = (c: string) => /^[0-9A-Za-z]+(-[0-9A-Za-z]+){2,3}$/.test(c.trim());
  // A plot with a plot number is a CRDA plot, so the approval starts as CRDA unless the person chose something else.
  const selectCrda = (code: string) => {
    const sel = formRef.current?.elements.namedItem("approvalAuthority") as HTMLSelectElement | null;
    if (sel && code.trim() && sel.value === "") sel.value = "CRDA";
  };
  const onCodeChange = (value: string) => {
    clearTimeout(timer.current);
    if (!apcrda.data?.enabled) return;
    setChoices([]);
    if (!looksComplete(value) && !looksPartial(value)) { setFetchMsg(null); return; }
    timer.current = setTimeout(() => void fetchOfficial(value), 300);
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (!user) { // Keep what they typed, sign in, then come back to a filled form. Photos have to be added again.
      const draft: Record<string, string | boolean> = {};
      fd.forEach((v, k) => { if (typeof v === "string") draft[k] = v === "on" ? true : v; });
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* optional */ }
      navigate("/login", { state: { from: "/post" } });
      return;
    }
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    const docs: Partial<Record<DocKey, boolean>> = {};
    DOC_KEYS.forEach((k) => { if (fd.get("doc-" + k)) docs[k] = true; });
    setBusy(true); setErr("");
    try {
      await onSave({
        title: s("title"), plotCode: s("plotCode"), village: s("village"), type: s("type") as PlotInput["type"], facing: s("facing"),
        sizeSqYd: Number(fd.get("sizeSqYd")), pricePerSqYd: Number(fd.get("pricePerSqYd")),
        landmark: s("landmark"), lat: num(fd.get("lat")), lng: num(fd.get("lng")), description: s("description"),
        approvalAuthority: s("approvalAuthority"), approvalNumber: s("approvalNumber"), docs, hidePlotCode: !!fd.get("hidePlotCode"),
      }, files);
    } catch (x) { setErr(errorText(x)); setBusy(false); }
  }

  const inr = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} L` : `₹${n.toLocaleString("en-IN")}`);
  return (
    <form className="post-grid" onSubmit={submit} ref={formRef} onInput={updateTotal}>
      <div className="post-main">
        <div className="dcard">
          <h2>The plot</h2>
          <p className="muted">Have an LPS plot code? Add it first and we fill in the rest from APCRDA records. No code? Skip it and fill in the details yourself.</p>
          <div className="field"><label htmlFor="pf-code">Plot code (optional)</label>
            <input id="pf-code" name="plotCode" maxLength={40} defaultValue={initial?.plotCode ?? prefillCode} placeholder="13-535-2974-11-C18" autoCapitalize="characters"
              onChange={(e) => { onCodeChange(e.target.value); selectCrda(e.target.value); setHasCode(!!e.target.value.trim()); }} onBlur={(e) => { if (apcrda.data?.enabled && e.target.value.trim()) void fetchOfficial(e.target.value); }} />
            {fetching && <p className="muted tiny" style={{ marginTop: 6 }}>Looking up the plot…</p>}
            {fetchMsg && <div className={"alert" + (fetchMsg.ok ? " ok" : "")} role="status" style={{ marginTop: 8 }}>{fetchMsg.text}</div>}
            {choices.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                {choices.map((c) => <button key={c.code} type="button" className="btn alt sm" onClick={() => void fetchOfficial(c.code)}>{c.code}{c.village ? ` · ${c.village}` : ""}</button>)}
              </div>
            )}
            {hasCode && (<>
              <label className="checkrow" style={{ marginTop: 8 }}><input type="checkbox" name="hidePlotCode" defaultChecked={initial ? initial.hidePlotCode : user?.accountType !== "owner" && user?.role !== "admin"} /> Keep the plot number private{!initial && user?.accountType !== "owner" && user?.role !== "admin" ? " (default for dealers)" : ""}</label>
              <p className="muted tiny" style={{ margin: "2px 0 0" }}>Buyers will not see the number, and we show only a wide-area map instead of the close-up. Our team can still see it to verify your plot.</p>
            </>)}
          </div>
          <div className="row2">
            <div className="field"><label htmlFor="pf-vil">Village / location</label><input id="pf-vil" name="village" required minLength={2} maxLength={60} defaultValue={initial?.village} /></div>
            <div className="field"><label htmlFor="pf-land">Nearest landmark</label><input id="pf-land" name="landmark" maxLength={80} defaultValue={initial?.landmark} /></div>
          </div>
          <div className="row2">
            <div className="field"><label htmlFor="pf-type">Type</label><select id="pf-type" name="type" defaultValue={initial?.type ?? "Residential"}><option>Residential</option><option>Commercial</option></select></div>
            <div className="field"><label htmlFor="pf-face">Facing</label><select id="pf-face" name="facing" defaultValue={initial?.facing ?? "East"} onChange={() => { facingTouched.current = true; }}>{FACINGS.map((f) => <option key={f}>{f}</option>)}</select></div>
          </div>
          <div className="row2">
            <div className="field"><label htmlFor="pf-size">Size (sq.yd)</label><input id="pf-size" name="sizeSqYd" type="number" required min={10} defaultValue={initial?.sizeSqYd} /></div>
            <div className="field"><label htmlFor="pf-price">Price per sq.yd (₹)</label><input id="pf-price" name="pricePerSqYd" type="number" required min={1} defaultValue={initial?.pricePerSqYd} /></div>
          </div>
          <details className="more-fields" open={!!(initial?.lat || initial?.lng)}>
            <summary>Map pin (filled in automatically for APCRDA plots)</summary>
            <div className="row2">
              <div className="field"><label htmlFor="pf-lat">Latitude</label><input id="pf-lat" name="lat" type="number" step="any" min={-90} max={90} defaultValue={initial?.lat ?? ""} /></div>
              <div className="field"><label htmlFor="pf-lng">Longitude</label><input id="pf-lng" name="lng" type="number" step="any" min={-180} max={180} defaultValue={initial?.lng ?? ""} /></div>
            </div>
          </details>
        </div>

        <div className="dcard">
          <h2>Listing</h2>
          <div className="field"><label htmlFor="pf-title">Title</label><input id="pf-title" name="title" required minLength={3} maxLength={120} defaultValue={initial?.title} placeholder="e.g. 200 sq.yd east facing plot in Mandadam" /></div>
          <div className="field"><label htmlFor="pf-desc">Description</label><textarea id="pf-desc" name="description" rows={5} maxLength={2000} defaultValue={initial?.description} placeholder="Road width, nearby landmarks, why this plot, anything a buyer should know." /></div>
        </div>

        {(withPhotos || photoSlot) && (
          <div className="dcard">
            <h2>Photos</h2>
            {photoSlot ?? <PhotoPicker files={files} onChange={setFiles} />}
          </div>)}
      </div>

      <aside className="post-side">
        <div className="dcard">
          <h2>Approval and documents</h2>
          <div className="field"><label htmlFor="pf-appr">Approved by</label>
            <select id="pf-appr" name="approvalAuthority" defaultValue={initial?.approvalAuthority || (initial?.plotCode || prefillCode ? "CRDA" : "")}>{APPROVALS.map((a) => <option key={a} value={a}>{a || "Not approved / not sure"}</option>)}</select></div>
          <div className="field"><label htmlFor="pf-aprn">Approval / LP number</label><input id="pf-aprn" name="approvalNumber" maxLength={40} defaultValue={initial?.approvalNumber} /></div>
          <fieldset className="docs">
            <legend>Documents you have</legend>
            {DOC_KEYS.map((k) => (
              <label key={k} className="checkrow"><input type="checkbox" name={"doc-" + k} defaultChecked={!!initial?.docs[k]} /> {DOC_LABELS[k]}</label>))}
            <p className="muted tiny">Tick only what you can show. Our team checks documents before marking them verified, and false claims can get a listing removed.</p>
          </fieldset>
        </div>

        <div className="dcard publish">
          <div className="total"><span className="muted">Total value</span><b>{total ? inr(total) : "—"}</b></div>
          {note && <p className="muted tiny" style={{ margin: "0 0 12px" }}>{note}</p>}
          {err && <div className="alert" role="alert">{err}</div>}
          <button className="btn lg" style={{ width: "100%" }} disabled={busy}>{busy ? "Saving…" : label}</button>
          {onCancel && <button type="button" className="btn alt lg" style={{ width: "100%", marginTop: 10 }} disabled={busy} onClick={onCancel}>Cancel</button>}
        </div>
      </aside>
    </form>
  );
}

export function PostProperty() {
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const { user } = useAuth();
  const needs = user && user.role !== "admin"
    ? !user.phone ? "Add your mobile number before posting, so buyers and our team can reach you."
      : !user.phoneVerified ? "Verify your mobile number on WhatsApp before posting. It takes a minute, and you do it from your account page." : "" : "";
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
    <section><div className="wrap">
      <Link className="back-link" to={user ? "/account" : "/"}>← {user ? "Back to my account" : "Back home"}</Link>
      <div className="post-head"><h1>Post property</h1>
        <p className="muted">Add your plot code to fill in the details automatically, or post without one. New listings are reviewed before they appear publicly.</p></div>
      {!user && <div className="alert ok" role="status" style={{ maxWidth: 1180, margin: "0 auto 16px" }}>Fill in your plot details now. We ask you to sign in or create an account only when you submit, and your details are kept.</div>}
      <PlotForm onCancel={user ? () => navigate("/account") : undefined} label={user ? "Submit for review" : "Sign in to post your plot"} note={user ? "Our team reviews every listing, usually before it goes live." : "It only takes a moment, and your details are kept. Our team reviews every listing, usually before it goes live."} withPhotos prefillCode={sp.get("code") ?? undefined} onSave={async (d, files) => {
        const created = await api<Plot>("POST", "/plots", d);
        const failures = files.length ? await uploadAll(created.id, files) : [];
        if (failures.length) {
          navigate(`/my-listings/${created.id}/edit`, { state: { notice: `Your listing was saved, but ${failures.length} photo(s) did not upload: ${failures[0]} You can add them below.` } });
        } else navigate("/account");
      }} />
    </div></section>
  );
}

export function EditProperty() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const { data, error, reload } = useGet<Plot>(`/plots/${id}`);
  return (
    <section><div className="wrap">
      <Link className="back-link" to="/account">← Back to my account</Link>
      <div className="post-head"><h1>Edit listing</h1>
        <p className="muted">Saving changes sends the listing back for review.</p></div>
      {notice && <div className="alert" role="status" style={{ maxWidth: 1180, margin: "0 auto 16px" }}>{notice}</div>}
      {data ? (
        <PlotForm initial={data} onCancel={() => navigate("/account")} label="Save changes" note="Saving sends this listing back to our team for review."
          photoSlot={<PhotoManager plotId={data.id} ids={data.photoIds ?? []} onChange={reload} />}
          onSave={async (d) => { await api("PUT", `/plots/${id}`, d); navigate("/account"); }} />
      ) : <Loading error={error} />}
    </div></section>
  );
}
