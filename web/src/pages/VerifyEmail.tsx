import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, errorText, getToken } from "../api";
import { useAuth } from "../auth";
import type { User } from "../types";

export default function VerifyEmail() {
  const [sp] = useSearchParams();
  const { setUser, user } = useAuth();
  const [state, setState] = useState<{ status: "working" | "ok" | "error"; text?: string }>({ status: "working" });
  const ran = useRef(false); // the link works once, so make sure we only use it once

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const token = sp.get("token");
    if (!token) { setState({ status: "error", text: "This link is incomplete. Open the link from your email again." }); return; }
    api<{ user: User }>("POST", "/auth/verify-email", { token }).then(
      (r) => { if (getToken() && user?.id === r.user.id) setUser(r.user); setState({ status: "ok" }); },
      (e) => setState({ status: "error", text: errorText(e) }),
    );
  }, [sp, setUser, user]);

  return (
    <section><div className="wrap"><div className="narrow">
      <h1>{state.status === "ok" ? "Email verified" : state.status === "error" ? "We could not verify your email" : "Verifying…"}</h1>
      {state.status === "ok" && <><p>Thank you. Your email address is confirmed.</p><p><Link className="btn" to="/account">Go to your account</Link></p></>}
      {state.status === "error" && <><div className="alert">{state.text}</div><p style={{ marginTop: 16 }}><Link className="btn" to="/account">Ask for a new link</Link></p></>}
    </div></div></section>
  );
}
