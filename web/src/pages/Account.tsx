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
  return (
    <div className="panel">
      <h2>Email</h2>
      <p>{user!.email} {user!.emailVerified ? <span className="pill approved">✔ Verified</span> : <span className="pill pending">Not verified</span>}</p>
      {!user!.emailVerified && (<>
        <p className="muted">{user!.phoneVerified ? "Optional, because your WhatsApp number is verified. You can still confirm this address by opening the link we emailed you." : "Open the link we emailed you to confirm this address, or verify your WhatsApp number below instead. Either one lets you post plots and save searches. Check your spam folder too."}</p>
        <button className="btn alt sm" onClick={resend} disabled={busy}>{busy ? "Sending…" : "Send the link again"}</button>
      </>)}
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
  const done = !!user.phone && (user.emailVerified || user.phoneVerified);
  return (
    <section><div className="wrap"><div className="narrow" style={{ maxWidth: 640 }}>
      <h1>{state.welcome ? "Welcome to SaraProps" : "Your account"}</h1>
      <p className="muted">{user.name}</p>
      {state.welcome && <div className="alert ok" role="status" style={{ marginBottom: 16 }}>
        {state.emailSent ? `Your account is ready. We emailed a link to ${user.email}.` : "Your account is ready. We could not send the verification email just now, so use the button below to try again."}</div>}
      <div style={{ display: "grid", gap: 16, textAlign: "left" }}>
        <EmailSection />
        <PhoneSection />
      </div>
      {done && <p style={{ marginTop: 16 }}><Link className="btn" to="/post">Post a property</Link></p>}
    </div></div></section>
  );
}
