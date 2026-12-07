import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api, errorText, useGet } from "../api";
import { useAuth } from "../auth";
import AccountTypePicker from "../components/AccountType";
import { ACCOUNT_LABEL, fmtPhone, type AccountType, type Plot, type User } from "../types";
import { EnquiriesPanel, ListingsPanel, stateOf, type Enq } from "./MyListings";
import { T } from "../i18n";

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
    <div className="srow">
      <div className="srow-label"><h2><T>Account type</T></h2><p className="muted tiny"><T>Everyone starts as a dealer. Switch to owner if you are selling your own plot.</T></p></div>
      <div className="srow-body">
      <AccountTypePicker value={user!.accountType} onChange={(v) => void change(v)} disabled={busy} />
      {note && <div className={"alert" + (note.ok ? " ok" : "")} role="status" style={{ marginTop: 10 }}>{note.text}</div>}
    </div></div>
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
    <div className="srow">
      <div className="srow-label"><h2><T>Email</T></h2><p className="muted tiny">Optional. Used for updates by email. Signing in and posting only need your mobile number.</p></div>
      <div className="srow-body">
      {user!.email && !adding ? (<>
        <p>{user!.email} {user!.emailVerified ? <span className="pill approved"><T>✔ Verified</T></span> : <span className="pill pending"><T>Not verified</T></span>}</p>
        {!user!.emailVerified && <p className="muted">Verify it to turn on anything that needs email. Open the link we emailed you. Check spam too.</p>}
        <p style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!user!.emailVerified && <button className="btn alt sm" onClick={resend} disabled={busy}>{busy ? "Sending…" : "Send the link again"}</button>}
          <button className="btn alt sm" onClick={() => setAdding(true)}><T>Change</T></button>
        </p>
      </>) : adding || !user!.email ? (
        <form className="stack" onSubmit={save}>
          <p className="muted">Add an email for updates by email. You need to verify it before those are turned on. Signing in and posting only use your mobile number.</p>
          <input name="email" type="email" defaultValue={user!.email} autoComplete="email" aria-label="Email" />
          <p style={{ display: "flex", gap: 8 }}><button className="btn sm" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            {adding && <button type="button" className="btn alt sm" onClick={() => setAdding(false)}><T>Cancel</T></button>}</p>
        </form>) : null}
      {note && <div className={"alert" + (note.ok ? " ok" : "")} role="status" style={{ marginTop: 10 }}>{note.text}</div>}
    </div></div>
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
    <div className="srow">
      <div className="srow-label"><h2><T>Mobile number</T></h2><p className="muted tiny"><T>Your sign-in, and how buyers reach you. To change it, contact us.</T></p></div>
      <div className="srow-body">
      {editing ? (
        <form className="stack" onSubmit={save} style={{ maxWidth: 360 }}>
          <div><label htmlFor="ac-phone"><T>Mobile number</T></label><input id="ac-phone" name="phone" type="tel" required inputMode="tel" defaultValue={user!.phone ? fmtPhone(user!.phone) : ""} placeholder="98765 43210" /></div>
          <div className="hint" style={{ marginTop: 0 }}><button className="btn sm" disabled={busy}>{busy ? "Saving…" : "Save number"}</button>
            {user!.phone && <button type="button" className="btn alt sm" onClick={() => setEditing(false)}><T>Cancel</T></button>}</div>
        </form>
      ) : (<>
        <p>{fmtPhone(user!.phone)} {user!.phoneVerified ? <span className="pill approved"><T>✔ Verified on WhatsApp</T></span> : <span className="pill pending"><T>Not verified</T></span>}
          </p>
        {!user!.phoneVerified && (<>
          <p className="muted">Verify your number on WhatsApp. Tap the button, then send the message that opens. It contains a one-time code, and sending it from this number proves it is yours.</p>
          <button className="btn wa" onClick={startWhatsApp} disabled={busy}>{busy ? "Opening…" : "Verify on WhatsApp"}</button>
        </>)}
        {wa && !user!.phoneVerified && (
          <div className="panel" style={{ marginTop: 12 }}>
            <p><b><T>Waiting for your message…</T></b> Send it from <b>{fmtPhone(user!.phone)}</b>. This page updates by itself once we receive it, which can take a short while.</p>
            <p className="muted">Your code: <b>{wa.code}</b> (valid for 30 minutes). WhatsApp did not open? <a href={wa.link} target="_blank" rel="noopener noreferrer">Open it again</a>.</p>
          </div>)}
      </>)}
      {note && <div className={"alert" + (note.ok ? " ok" : "")} role="status" style={{ marginTop: 10 }}>{note.text}</div>}
    </div></div>
  );
}

type Tab = "listings" | "enquiries" | "profile";

/** Permanently deletes the account and its data (Google Play and good practice both require this). Asks for the password again. */
function DeleteAccountSection() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  async function remove(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    setBusy(true); setNote(null);
    try {
      await api("DELETE", "/auth/me", { password });
      logout();
      navigate("/", { replace: true });
    } catch (err) { setNote({ ok: false, text: errorText(err) }); setBusy(false); }
  }
  return (
    <section className="srow" id="delete-account">
      <div className="srow-label"><h2><T>Delete account</T></h2><p className="muted tiny"><T>Permanently removes your account and everything tied to it. This can't be undone.</T></p></div>
      <div className="srow-body">
        {!open ? <button type="button" className="btn alt sm" onClick={() => setOpen(true)}><T>Delete my account</T></button> : (
          <form onSubmit={remove} className="stack">
            <p>This deletes your profile, your listings and their photos, the enquiries you sent or received, your saved searches and your notification settings. Type your password to confirm.</p>
            <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
            {note && <div className={note.ok ? "ok-text" : "alert"} role="alert">{note.text}</div>}
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn danger sm" disabled={busy}>{busy ? "Deleting…" : "Delete everything"}</button>
              <button type="button" className="btn alt sm" onClick={() => { setOpen(false); setNote(null); }}>Cancel</button>
            </div>
          </form>)}
      </div>
    </section>
  );
}

function ProfilePanel() {
  const { user } = useAuth();
  return (
    <div className="panel settings">
      <PhoneSection />
      <EmailSection />
      <AccountTypeSection />
      {user?.role !== "admin" && <DeleteAccountSection />}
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
  const countOf = (k: string) => plots.data?.filter((p) => stateOf(p).key === k).length ?? 0;
  const live = countOf("live"), review = countOf("review"), inactive = countOf("inactive"), sold = countOf("sold");
  const week = Date.now() - 7 * 864e5;
  const recent = enq.data?.filter((e) => new Date(e.createdAt).getTime() > week).length ?? 0;
  const tabs: [Tab, string, number | undefined][] = [["listings", "Listings", plots.data?.length], ["enquiries", "Enquiries", enq.data?.length], ["profile", "Profile", undefined]];
  return (
    <section className="acct"><div className="wrap">
      {state.welcome && <div className="alert ok" role="status" style={{ marginBottom: 16 }}>
        {state.emailSent ? `Your account is ready. We emailed a link to ${user.email}. Now verify your mobile number on WhatsApp.` : "Your account is ready. Verify your mobile number on WhatsApp to start posting."}</div>}
      <header className="panel acct-head">
        <span className="avatar" aria-hidden="true">{(user.name.trim()[0] ?? "?").toUpperCase()}</span>
        <div className="acct-id">
          <h1>{user.name}</h1>
          <div className="acct-badges">
            <span className="pill">{ACCOUNT_LABEL[user.accountType]}</span>
            {user.phone ? (user.phoneVerified ? <span className="pill approved"><T>✔ Mobile verified</T></span> : <button className="pill pending linkpill" onClick={() => go("profile")}><T>Verify mobile</T></button>) : <button className="pill pending linkpill" onClick={() => go("profile")}><T>Add mobile</T></button>}
            {user.email && (user.emailVerified ? <span className="pill approved"><T>✔ Email verified</T></span> : <span className="pill pending"><T>Email not verified</T></span>)}
          </div>
        </div>
        {needsPhone ? <button className="btn" onClick={() => go("profile")}><T>Verify mobile to post</T></button> : <Link className="btn" to="/post"><T>+ Post property</T></Link>}
      </header>
      <div className="acct-cols">
        <div className="acct-content">
        <div className="tabbar" role="tablist" aria-label="My account">
          {tabs.map(([t, label, n]) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => go(t)}>
              <T>{label}</T>{n !== undefined && <span className="count">{n}</span>}
            </button>))}
        </div>
        {needsPhone && tab !== "profile" && <div className="alert" role="status" style={{ marginBottom: 16 }}>
          Verify your mobile number to post listings. <button className="link" onClick={() => go("profile")}><T>Verify now</T></button></div>}
        {tab === "listings" && <ListingsPanel plots={plots} enquiries={enq.data} />}
        {tab === "enquiries" && <EnquiriesPanel enq={enq} />}
        {tab === "profile" && <ProfilePanel />}
        </div>
        <aside className="kpis" aria-label="Summary">
          <div className="kpi"><b>{live}</b><span><T>Live listings</T></span></div>
          <div className="kpi"><b>{review}</b><span><T>In review</T></span></div>
          <div className="kpi"><b>{inactive}</b><span><T>Inactive</T></span></div>
          <div className="kpi"><b>{sold}</b><span><T>Sold</T></span></div>
          <div className="kpi"><b>{enq.data?.length ?? 0}</b><span>Enquiries{recent ? ` · ${recent} this week` : ""}</span></div>
        </aside>
      </div>
    </div></section>
  );
}
