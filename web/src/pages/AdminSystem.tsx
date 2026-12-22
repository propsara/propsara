import { useEffect, useRef, useState } from "react";
import { api, errorText, useGet } from "../api";
import { Loading } from "../components/bits";

/*
 * The Admin page's System tab: site upkeep, one section per job (spec 2026-12-22-admin-system-page). Each section reads
 * its own endpoints (D8), and the notices above the tabs read the same ones (SystemNotices below). English only, like Admin.
 */

export interface CopyView { copy: { copiedAt: string; plots: number; codes: number } | null; pictures: { count: number; megabytes: number } }
export interface RunView {
  id: number; startedAt: string; finishedAt: string | null; seconds: number | null; outcome: "updated" | "failed" | "stopped" | "running";
  plots: number | null; startedFrom: string; startedBy: string | null; error: string | null;
}
export interface MigrationsView { applied: number; latest: { name: string; appliedAt: string } | null; missing: string[]; unknown: string[] }

const num = (v: number) => v.toLocaleString("en-IN");
const plural = (k: number, one: string, many = `${one}s`) => `${num(k)} ${k === 1 ? one : many}`;
const clock = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** "22 Dec, 10:12 am" */
const shortWhen = (iso: string) => { const d = new Date(iso); return `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${clock(d)}`; };
/** How old the copy is, which matters more than its counts (R2.1): "today, 10:14 am", "12 days ago, 10 Dec 2026". */
function age(iso: string) {
  const d = new Date(iso);
  const days = Math.round((dayStart(new Date()) - dayStart(d)) / 86_400_000);
  return days <= 0 ? `today, ${clock(d)}` : days === 1 ? `yesterday, ${clock(d)}` : `${days} days ago, ${day(d)}`;
}
const duration = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);
/** A reason's first line, as a sentence. */
const firstLine = (text: string) => `${text.split("\n")[0].replace(/[\s.:]+$/, "")}.`;
const migrationName = (file: string) => file.replace(/\.sql$/, "");
const who = (r: RunView) =>
  r.startedFrom === "admin" ? `by ${r.startedBy ?? "an admin"}` : r.startedFrom === "command" ? "from the command line" : "automatically";

export function SystemTab() {
  return (
    <div className="panel settings sys">
      <ApcrdaSection />
      <DatabaseSection />
    </div>
  );
}

function ApcrdaSection() {
  const state = useGet<CopyView>("/admin/apcrda");
  const runs = useGet<RunView[]>("/admin/apcrda/runs?limit=10");
  const { reload: reloadState } = state, { reload: reloadRuns } = runs;
  const [err, setErr] = useState("");
  const [starting, setStarting] = useState(false);
  // A failed check (a dropped connection) clears runs.data: keep showing the last list, so the history stays and an
  // update in progress keeps being checked.
  const lastRuns = useRef<RunView[] | undefined>(undefined);
  if (runs.data) lastRuns.current = runs.data;
  const list = runs.data ?? lastRuns.current;
  const running = list?.find((r) => r.outcome === "running");
  // "Updating…" from the press until the list that shows the new run has loaded, so the button does not flash back.
  useEffect(() => { setStarting(false); }, [runs.data]);

  // While an update runs, check every 5 seconds; when it ends, show the new copy (R2.4).
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) reloadState();
    wasRunning.current = !!running;
    if (!running) return;
    const timer = setInterval(reloadRuns, 5000);
    return () => clearInterval(timer);
  }, [running?.id, reloadRuns, reloadState]); // eslint-disable-line react-hooks/exhaustive-deps

  async function update() {
    setStarting(true); setErr("");
    try { await api("POST", "/admin/apcrda/runs"); }
    catch (x) { setErr(errorText(x)); setStarting(false); }
    reloadRuns();
  }

  const s = state.data;
  return (
    <div className="srow">
      <div className="srow-label">
        <h2>APCRDA plots</h2>
        <p className="muted tiny">Plot lookups, plot pictures and the map overlay use this copy of APCRDA's LPS layers.</p>
      </div>
      <div className="srow-body">
        {!s ? <Loading error={state.error} /> : <div>
          <p className="sys-lead">{s.copy
            ? <>Copied {age(s.copy.copiedAt)}: {num(s.copy.plots)} plots, {num(s.copy.codes)} with a plot code.</>
            : <>There is no copy yet, so plot lookups, plot pictures and the map overlay are off.</>}</p>
          <p className="muted">{plural(s.pictures.count, "plot picture")} stored ({s.pictures.megabytes} MB).</p>
        </div>}
        {running && <p className="sys-running" role="status">
          Updating from APCRDA, started {clock(new Date(running.startedAt))}. This takes a few minutes. You can leave this page.
        </p>}
        <div className="sys-action">
          <button className="btn" disabled={!!running || starting || !s} onClick={update}>{running || starting ? "Updating…" : "Update from APCRDA"}</button>
        </div>
        {err && <div className="alert" role="alert">{err}</div>}
        {runs.error && <div className="alert">{runs.error}</div>}
        {!!list?.length && <RunHistory runs={list} />}
      </div>
    </div>
  );
}

const OUTCOME: Record<RunView["outcome"], [label: string, pill: string]> = {
  updated: ["Updated", "approved"], failed: ["Failed", "rejected"], stopped: ["Stopped", ""], running: ["Running", "pending"],
};

/** The last 10 runs, newest first (R2.7). A failure's whole reason opens from its first line. */
function RunHistory({ runs }: { runs: RunView[] }) {
  return (
    <div>
      <h3 className="sys-h3">Recent updates</h3>
      <ul className="runs">
        {runs.map((r) => {
          const [label, pill] = OUTCOME[r.outcome];
          const reason = r.outcome === "failed" || r.outcome === "stopped" ? r.error : null;
          return (
            <li key={r.id}>
              <span className="runs-when">{shortWhen(r.startedAt)}</span>
              <span className={`pill ${pill}`}>{label}</span>
              <div className="runs-what">
                <div>
                  {r.outcome === "updated" && r.plots != null && <>{num(r.plots)} plots{r.seconds != null && ` in ${duration(r.seconds)}`}</>}
                  {r.outcome === "running" && "Downloading and checking"}
                  {reason && (reason.includes("\n")
                    ? <details><summary>{firstLine(reason)}</summary><pre>{reason.split("\n").slice(1).join("\n").trim()}</pre></details>
                    : firstLine(reason))}
                </div>
                <span className="runs-who">{who(r)}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DatabaseSection() {
  const m = useGet<MigrationsView>("/admin/database/migrations");
  const [check, setCheck] = useState<{ busy?: boolean; differences?: string[]; error?: string }>({});
  async function compare() {
    setCheck({ busy: true });
    try { setCheck(await api<{ differences: string[] }>("GET", "/admin/database/schema-differences")); }
    catch (x) { setCheck({ error: errorText(x) }); }
  }

  const d = m.data;
  return (
    <div className="srow">
      <div className="srow-label">
        <h2>Database</h2>
        <p className="muted tiny">Whether the database has every change this version of the site needs.</p>
      </div>
      <div className="srow-body">
        {!d ? <Loading error={m.error} /> : d.missing.length
          ? <div className="alert">
              Missing {plural(d.missing.length, "migration")} this version needs: {d.missing.map(migrationName).join(", ")}.
              {" "}Migrations are applied when main is deployed. If this does not clear after a deploy, the deploy did not migrate.
            </div>
          : <p className="sys-lead">Up to date: {plural(d.applied, "migration")} applied
              {d.latest && <>, the latest on {day(new Date(d.latest.appliedAt))} ({migrationName(d.latest.name)})</>}.</p>}
        {!!d?.unknown.length && <p className="muted">
          The database also has {plural(d.unknown.length, "migration")} this version does not include, probably from a newer version: {d.unknown.map(migrationName).join(", ")}.
        </p>}
        <div className="sys-action">
          <button className="btn alt" disabled={check.busy} onClick={compare}>{check.busy ? "Checking the tables…" : "Check the tables"}</button>
        </div>
        {check.differences && (check.differences.length
          ? <div className="alert">The tables differ from the code:<ul>{check.differences.map((x) => <li key={x}>{x}</li>)}</ul></div>
          : <div className="alert ok">The tables match the code.</div>)}
        {check.error && <div className="alert">{check.error}</div>}
      </div>
    </div>
  );
}

/** The notices above the Admin tabs: nothing unless something needs attention, and nothing while an update runs (R4).
 * "Open System" switches to the System tab. */
export function SystemNotices({ onOpen }: { onOpen: () => void }) {
  const state = useGet<CopyView>("/admin/apcrda");
  const runs = useGet<RunView[]>("/admin/apcrda/runs?limit=1");
  const m = useGet<MigrationsView>("/admin/database/migrations");
  const last = runs.data?.[0];
  const notes: string[] = [];
  if (last?.outcome !== "running") {
    if (state.data && !state.data.copy) notes.push("There is no APCRDA copy yet, so plot lookups, plot pictures and the map overlay are off.");
    if (last && (last.outcome === "failed" || last.outcome === "stopped")) {
      notes.push(`The APCRDA copy did not update on ${shortWhen(last.startedAt)}: ${firstLine(last.error ?? "Stopped before it finished")}`);
    }
  }
  if (m.data?.missing.length) notes.push(`The database is missing ${plural(m.data.missing.length, "migration")} this version needs.`);
  if (!notes.length) return null;
  return (
    <div className="sys-notices">
      {notes.map((t) => <div key={t} className="alert">{t} <button className="link" onClick={onOpen}>Open System</button></div>)}
    </div>
  );
}
