import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, errorText } from "../api";
import { useAuth } from "../auth";
import { fmtPhone, type User } from "../types";

type Note = { ok: boolean; text: string } | null;

function EmailSection({ initial }: { initial?: string }) {
  const { user } = useAuth();
  const [note, setNote] = useState<Note>(initial ? { ok: true, text: initial } : null);
  const [busy, setBusy] = useState(false);
  async function resend() {
    setBusy(true); setNote(null);
    try { await api("POST", "/auth/resend-verification"); setNote({ ok: true, text: `We sent a new link to ${user!.email}.` }); }
    catch (e) { setNote({ ok: false, text: errorText(e) }); }
    setBusy(false);
  }
  const { setUser } = useAuth();
  const [adding, setAdding] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setNote(null);
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    try {
      setUser(await api<User>("PATCH", "/auth/me", { email }));
      setAdding(false);
      setNote({ ok: true, text: email ? `We sent a link to ${email}. Open it to verify.` : "Email removed." });
    } catch (x) { setNote({ ok: false, text: errorText(x) }); }
    setBusy(false);
  }
  return (
    <div className="panel">
      <h2>Email <span className="muted" style={{ fontWeight: 400, fontSize: ".85em" }}>(optional)</span></h2>
      {user!.email && !adding ? (<>
        <p>{user!.email} {user!.emailVerified ? <span className="pill approved">✔ Verified</span> : <span className="pill pending">Not verified</span>}</p>
        {!user!.emailVerified && <p className="muted">Verify it to turn on anything that needs email. Open the link we emailed you. Check spam too.</p>}
        <p style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!user!.emailVerified && <button className="btn alt sm" onClick={resend} disabled={busy}>{busy ? "Sending…" : "Send the link again"}</button>}
          <button className="btn alt sm" onClick={() => setAdding(true)}>Change</button>
        </p>
      </>) : adding || !user!.email ? (
        <form className="stack" onSubmit={save}>
          <p className="muted">Add an email for updates by email. You need to verify it before those are turned on. Signing in and posting only use your mobile number.</p>
          <input name="email" type="email" defaultValue={user!.email} autoComplete="email" aria-label="Email" />
          <p style={{ display: "flex", gap: 8 }}><button className="btn sm" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            {adding && <button type="button" className="btn alt sm" onClick={() => setAdding(false)}>Cancel</button>}</p>
        </form>) : null}
      {note && <div className={"alert" + (note.ok ? " ok" : "")} role="status" style={{ marginTop: 10 }}>{note.text}</div>}
    </div>
  );
}

function PhoneSection() {
  const { user, refresh, setUser } = useAuth();
  const [editing, setEditing] = useState(!user!.phone);
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [wa, setWa] = useState<{ code: string; link: string } | null>(null);

  // After the person sends the WhatsApp message, check every few seconds whether it has been confirmed.
  useEffect(() => {
    if (!wa || user!.phoneVerified) return;
    const t = setInterval(() => { void refresh().catch(() => {}); }, 4000);
    const stop = setTimeout(() => clearInterval(t), 10 * 60 * 1000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [wa, user, refresh]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const phone = String(new FormData(e.currentTarget).get("phone") ?? "");
    setBusy(true); setNote(null);
    try { setUser(await api<User>("PATCH", "/auth/me", { phone })); setEditing(false); setWa(null); }
    catch (x) { setNote({ ok: false, text: errorText(x) }); }
    setBusy(false);
  }
  async function startWhatsApp() {
    setBusy(true); setNote(null);
    try {
      const r = await api<{ code: string; link: string }>("POST", "/auth/phone/whatsapp-code");
      setWa(r);
      window.open(r.link, "_blank", "noopener");
    } catch (x) { setNote({ ok: false, text: errorText(x) }); }
    setBusy(false);
  }

  return (
    <div className="panel">
      <h2>Mobile number</h2>
      {editing ? (
        <form className="stack" onSubmit={save} style={{ maxWidth: 360 }}>
          <div><label htmlFor="ac-phone">Mobile number</label><input id="ac-phone" name="phone" type="tel" required inputMode="tel" defaultValue={user!.phone ? fmtPhone(user!.phone) : ""} placeholder="98765 43210" /></div>
          <div className="hint" style={{ marginTop: 0 }}><button className="btn sm" disabled={busy}>{busy ? "Saving…" : "Save number"}</button>
            {user!.phone && <button type="button" className="btn alt sm" onClick={() => setEditing(false)}>Cancel</button>}</div>
        </form>
      ) : (<>
        <p>{fmtPhone(user!.phone)} {user!.phoneVerified ? <span className="pill approved">✔ Verified on WhatsApp</span> : <span className="pill pending">Not verified</span>}
          {" "}<button className="link" onClick={() => setEditing(true)}>Change</button></p>
        {!user!.phoneVerified && (<>
          <p className="muted">Verify your number on WhatsApp. Tap the button, then send the message that opens. It contains a one-time code, and sending it from this number proves it is yours.</p>
          <button className="btn wa" onClick={startWhatsApp} disabled={busy}>{busy ? "Opening…" : "Verify on WhatsApp"}</button>
        </>)}
        {wa && !user!.phoneVerified && (
          <div className="panel" style={{ marginTop: 12 }}>
            <p><b>Waiting for your message…</b> Send it from <b>{fmtPhone(user!.phone)}</b>. This page updates by itself once we receive it, which can take a short while.</p>
            <p className="muted">Your code: <b>{wa.code}</b> (valid for 30 minutes). WhatsApp did not open? <a href={wa.link} target="_blank" rel="noopener noreferrer">Open it again</a>.</p>
          </div>)}
      </>)}
      {note && <div className={"alert" + (note.ok ? " ok" : "")} role="status" style={{ marginTop: 10 }}>{note.text}</div>}
    </div>
  );
}

export default function Account() {
  const { user } = useAuth();
  const state = (useLocation().state as { welcome?: boolean; emailSent?: boolean; from?: string } | null) ?? {};
  if (!user) return null;
  const done = !!user.phone && user.phoneVerified;
  return (
    <section><div className="wrap"><div className="narrow" style={{ maxWidth: 640 }}>
      <h1>{state.welcome ? "Welcome to SaraProps" : "Your account"}</h1>
      <p className="muted">{user.name}</p>
      {state.welcome && <div className="alert ok" role="status" style={{ marginBottom: 16 }}>
        {state.emailSent ? `Your account is ready. We emailed a link to ${user.email}. Now verify your mobile number on WhatsApp below.` : "Your account is ready. Verify your mobile number on WhatsApp below to start posting."}</div>}
      <div style={{ display: "grid", gap: 16, textAlign: "left" }}>
        <PhoneSection />
        <EmailSection />
      </div>
      {done && <p style={{ marginTop: 16 }}><Link className="btn" to="/post">Post a property</Link></p>}
    </div></div></section>
  );
}
