import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { api, errorText, useGet } from "../api";
import { useAuth } from "../auth";
import AccountTypePicker from "../components/AccountType";
import { ACCOUNT_LABEL, fmtPhone, type AccountType, type Plot, type User } from "../types";
import { EnquiriesPanel, ListingsPanel, type Enq } from "./MyListings";

type Note = { ok: boolean; text: string } | null;

function AccountTypeSection() {
  const { user, setUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  async function change(v: AccountType) {
    if (v === user!.accountType) return;
    setBusy(true); setNote(null);
    try { setUser(await api<User>("PATCH", "/auth/me", { accountType: v })); setNote({ ok: true, text: `Saved. You are listed as ${ACCOUNT_LABEL[v].toLowerCase()}.` }); }
    catch (e) { setNote({ ok: false, text: errorText(e) }); }
    setBusy(false);
  }
  return (
    <div className="panel">
      <h2>Account type</h2>
      <AccountTypePicker value={user!.accountType} onChange={(v) => void change(v)} disabled={busy} />
      <p className="muted tiny" style={{ margin: "8px 0 0" }}>Everyone starts as a dealer. Switch to owner if you are selling your own plot.</p>
      {note && <div className={"alert" + (note.ok ? " ok" : "")} role="status" style={{ marginTop: 10 }}>{note.text}</div>}
    </div>
  );
}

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
          </p>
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

type Tab = "listings" | "enquiries" | "profile";

function ProfilePanel() {
  return (
    <div style={{ display: "grid", gap: 16, textAlign: "left", maxWidth: 640 }}>
      <PhoneSection />
      <AccountTypeSection />
      <EmailSection />
    </div>
  );
}

export default function Account() {
  const { user } = useAuth();
  const state = (useLocation().state as { welcome?: boolean; emailSent?: boolean; from?: string } | null) ?? {};
  const [sp, setSp] = useSearchParams();
  const plots = useGet<Plot[]>("/my/plots");
  const enq = useGet<Enq[]>("/my/enquiries");
  if (!user) return null;
  const needsPhone = !user.phone || !user.phoneVerified;
  const asked = sp.get("tab");
  const tab: Tab = asked === "listings" || asked === "enquiries" || asked === "profile" ? asked : state.welcome || needsPhone ? "profile" : "listings";
  const go = (t: Tab) => setSp(t === "listings" ? {} : { tab: t }, { replace: true, state });
  const live = plots.data?.filter((p) => p.status === "approved").length ?? 0;
  const review = plots.data?.filter((p) => p.status === "pending").length ?? 0;
  const tabs: [Tab, string][] = [["listings", `Listings${plots.data ? ` (${plots.data.length})` : ""}`], ["enquiries", `Enquiries${enq.data ? ` (${enq.data.length})` : ""}`], ["profile", "Profile"]];
  return (
    <section><div className="wrap">
      <div className="meta" style={{ alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ marginBottom: 4 }}>{state.welcome ? "Welcome to SaraProps" : "My account"}</h1>
          <p className="muted" style={{ margin: 0 }}>{user.name} · {ACCOUNT_LABEL[user.accountType]}{" "}
            {user.phoneVerified ? <span className="pill approved">✔ Phone verified</span> : <span className="pill pending">Phone not verified</span>}</p>
        </div>
        {!needsPhone && <Link className="btn" to="/post">Post property</Link>}
      </div>
      {state.welcome && <div className="alert ok" role="status" style={{ margin: "16px 0" }}>
        {state.emailSent ? `Your account is ready. We emailed a link to ${user.email}. Now verify your mobile number on WhatsApp below.` : "Your account is ready. Verify your mobile number on WhatsApp below to start posting."}</div>}
      {needsPhone && !state.welcome && tab !== "profile" && <div className="alert" role="status" style={{ margin: "16px 0" }}>
        Verify your mobile number to post listings. <button className="link" onClick={() => go("profile")}>Verify now</button></div>}
      <div className="stats" style={{ margin: "20px 0" }}>
        <div><b>{live}</b>Live</div><div><b>{review}</b>In review</div><div><b>{enq.data?.length ?? 0}</b>Enquiries</div>
      </div>
      <div className="seg" role="tablist" aria-label="My account" style={{ marginBottom: 20 }}>
        {tabs.map(([t, label]) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => go(t)}>{label}</button>)}
      </div>
      {tab === "listings" && <ListingsPanel plots={plots} />}
      {tab === "enquiries" && <EnquiriesPanel enq={enq} />}
      {tab === "profile" && <ProfilePanel />}
    </div></section>
  );
}
