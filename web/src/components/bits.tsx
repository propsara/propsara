import { useState, type FormEvent, type ReactNode } from "react";
import { api, errorText } from "../api";
import type { PlotPage } from "../types";
import PlotCard from "./PlotCard";

export const Loading = ({ error }: { error?: string }) =>
  error ? <div className="alert">{error}</div> : <p className="muted">Loading…</p>;

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn alt sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="muted">Page {page} of {pages}</span>
      <button className="btn alt sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

export function PlotGrid({ data }: { data: PlotPage }) {
  return data.items.length
    ? <div className="grid">{data.items.map((p) => <PlotCard key={p.id} plot={p} />)}</div>
    : <p className="muted">No plots match your filters.</p>;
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
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const get = (k: string) => String(fd.get(k) ?? "").trim();
    setState({ busy: true });
    try {
      await api("POST", path, { name: get("name"), phone: get("phone"), ...(plotId ? { plotId } : {}), ...extra?.(get) });
      form.reset();
      setState({ ok: true, msg: "Thank you! We will contact you shortly." });
    } catch (err) {
      setState({ ok: false, msg: errorText(err) });
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <div><label htmlFor="lf-name">Name</label><input id="lf-name" name="name" required minLength={2} maxLength={80} /></div>
      <div><label htmlFor="lf-phone">Phone / WhatsApp</label><input id="lf-phone" name="phone" required inputMode="tel" placeholder="+91 98765 43210" /></div>
      {children}
      {state.msg && <div className={"alert" + (state.ok ? " ok" : "")} role="status">{state.msg}</div>}
      <button className="btn" disabled={state.busy}>{state.busy ? "Sending…" : submitLabel}</button>
    </form>
  );
}
