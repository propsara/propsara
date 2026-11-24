import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { errorText } from "../api";
import { useAuth } from "../auth";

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
      if (mode === "login") await login(g("email"), g("password"));
      else await register(g("name"), g("email"), g("password"));
      navigate(from, { replace: true });
    } catch (x) { setErr(errorText(x)); setBusy(false); }
  }

  return (
    <section><div className="wrap">
      <h1>{mode === "login" ? "Sign in" : "Create account"}</h1>
      <form className="stack" onSubmit={submit}>
        {mode === "register" && <div><label htmlFor="a-name">Name</label><input id="a-name" name="name" required minLength={2} autoComplete="name" /></div>}
        <div><label htmlFor="a-email">Email</label><input id="a-email" name="email" type="email" required autoComplete="email" /></div>
        <div><label htmlFor="a-pass">Password{mode === "register" ? " (min 8 characters)" : ""}</label>
          <input id="a-pass" name="password" type="password" required minLength={mode === "register" ? 8 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} /></div>
        {err && <div className="alert" role="alert">{err}</div>}
        <button className="btn" disabled={busy}>{mode === "login" ? "Sign in" : "Create account"}</button>
        <p className="muted">{mode === "login" ? <>New here? <Link to="/register" state={{ from }}>Create an account</Link></> : <>Already registered? <Link to="/login" state={{ from }}>Sign in</Link></>}</p>
      </form>
    </div></section>
  );
}

export const Login = () => <AuthForm mode="login" />;
export const Register = () => <AuthForm mode="register" />;
