import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { errorText } from "../api";
import { useAuth } from "../auth";
import Logo from "../components/Logo";
import AccountTypePicker from "../components/AccountType";

function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={from} replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const g = (k: string) => String(fd.get(k) ?? "");
    setBusy(true); setErr("");
    try {
      if (mode === "login") {
        await login(g("login"), g("password"));
        navigate(from, { replace: true });
      } else {
        const { emailSent } = await register(g("name"), g("email"), g("password"), g("phone"), (g("accountType") === "owner" ? "owner" : "dealer"));
        navigate("/account", { replace: true, state: { welcome: true, emailSent, from } });
      }
    } catch (x) { setErr(errorText(x)); setBusy(false); }
  }

  const isLogin = mode === "login";
  return (
    <div className="auth">
      <aside className="auth-side">
        <Logo light />
        <h2>{isLogin ? "Welcome back" : "Join SaraProps"}</h2>
        <p>{isLogin ? "Sign in to manage your listings and saved plots." : "Create a free account to save favorites and post your own plots."}</p>
        <ul><li>Save plots and compare later</li><li>Post your property free</li><li>Get direct calls and WhatsApp enquiries</li></ul>
      </aside>
      <div className="auth-main"><div className="auth-card">
        <div className="seg" role="tablist" aria-label="Sign in or create account" style={{ margin: "0 0 20px" }}>
          <button type="button" role="tab" aria-selected={isLogin} className={isLogin ? "on" : ""} onClick={() => navigate("/login", { state: { from }, replace: true })}>Sign in</button>
          <button type="button" role="tab" aria-selected={!isLogin} className={!isLogin ? "on" : ""} onClick={() => navigate("/register", { state: { from }, replace: true })}>Create account</button>
        </div>
        <h1>{isLogin ? "Sign in" : "Create account"}</h1>
        <p className="muted">{isLogin ? "Use your mobile number and password." : "It takes less than a minute."}</p>
        <form className="stack" onSubmit={submit}>
          {!isLogin && <div><label htmlFor="a-name">Name</label><input id="a-name" name="name" required minLength={2} autoComplete="name" /></div>}
          {isLogin
            ? <div><label htmlFor="a-login">Mobile number</label>
                <input id="a-login" name="login" required autoComplete="username" placeholder="98765 43210" /></div>
            : <div><label htmlFor="a-phone">Mobile number (we verify it on WhatsApp)</label>
                <input id="a-phone" name="phone" type="tel" required inputMode="tel" autoComplete="tel" placeholder="98765 43210" /></div>}
          {!isLogin && <AccountTypePicker />}
          {!isLogin && <div><label htmlFor="a-email">Email (optional)</label>
            <input id="a-email" name="email" type="email" autoComplete="email" placeholder="Only needed for email updates" /></div>}
          <div><label htmlFor="a-pass">Password{isLogin ? "" : " (min 8 characters)"}</label>
            <input id="a-pass" name="password" type="password" required minLength={isLogin ? 1 : 8} autoComplete={isLogin ? "current-password" : "new-password"} /></div>
          {err && <div className="alert" role="alert">{err}</div>}
          <button className="btn lg" disabled={busy}>{isLogin ? "Sign in" : "Create account"}</button>
        </form>
      </div></div>
    </div>
  );
}

export const Login = () => <AuthForm mode="login" />;
export const Register = () => <AuthForm mode="register" />;
