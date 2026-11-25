import { useState, type FormEvent, type ReactNode } from "react";
import { api, errorText } from "../api";
import type { PlotPage } from "../types";
import PlotCard from "./PlotCard";
import { T } from "../i18n";

export const Loading = ({ error }: { error?: string }) =>
  error ? <div className="alert">{error}</div> : <p className="muted"><T>Loading…</T></p>;

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn alt sm" disabled={page <= 1} onClick={() => onPage(page - 1)}><T>Previous</T></button>
      <span className="muted">Page {page} of {pages}</span>
      <button className="btn alt sm" disabled={page >= pages} onClick={() => onPage(page + 1)}><T>Next</T></button>
    </div>
  );
}

export function PlotGrid({ data }: { data: PlotPage }) {
  return data.items.length
    ? <div className="grid">{data.items.map((p) => <PlotCard key={p.id} plot={p} />)}</div>
    : <p className="muted"><T>No plots match your filters.</T></p>;
}

/** Posts a lead (enquiry or buyer requirement) and shows success/error. */
export function LeadForm({ path, plotId, children, submitLabel, extra }: {
  path: "/enquiries" | "/requirements";
  plotId?: number;
  children?: ReactNode;
  submitLabel: string;
  extra?: (get: (k: string) => string) => Record<string, unknown>;
}) {
  const [state, setState] = useState<{ ok?: boolean; msg?: string; busy?: boolean }>({});
  const [ready, setReady] = useState(false);
  // The button stays off until the name, a real phone number (10+ digits), any other required field and the consent box are all filled in.
  const check = (form: HTMLFormElement) => {
    const phoneDigits = String(new FormData(form).get("phone") ?? "").replace(/\D/g, "").length;
    setReady(form.checkValidity() && phoneDigits >= 10);
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const get = (k: string) => String(fd.get(k) ?? "").trim();
    if (!ready) return;
    setState({ busy: true });
    try {
      await api("POST", path, { name: get("name"), phone: get("phone"), consent: !!fd.get("consent"), ...(plotId ? { plotId } : {}), ...extra?.(get) });
      form.reset();
      setReady(false);
      setState({ ok: true, msg: plotId ? "Thank you! The seller will contact you shortly." : "Thank you! We will contact you shortly." });
    } catch (err) {
      setState({ ok: false, msg: errorText(err) });
    }
  }
  return (
    <form className="stack" onSubmit={submit} onInput={(e) => check(e.currentTarget)} onChange={(e) => check(e.currentTarget)}>
      <div className="row2">
        <div><label htmlFor="lf-name"><T>Name</T></label><input id="lf-name" name="name" required minLength={2} maxLength={80} autoComplete="name" /></div>
        <div><label htmlFor="lf-phone"><T>Phone / WhatsApp</T></label><input id="lf-phone" name="phone" required inputMode="tel" autoComplete="tel" placeholder="98765 43210" /></div>
      </div>
      {children}
      <label className="consent"><input type="checkbox" name="consent" required /> <span><T>I agree to be contacted by phone, WhatsApp or email about this enquiry.</T></span></label>
      {state.msg && <div className={"alert" + (state.ok ? " ok" : "")} role="status">{state.msg}</div>}
      <button className="btn" disabled={!ready || state.busy}>{state.busy ? "Sending…" : <T>{submitLabel}</T>}</button>
    </form>
  );
}
