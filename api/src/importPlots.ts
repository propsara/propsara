/**
 * One-off bulk import of a dealer's plots from a cleaned JSON file (see usage below).
 *
 *   tsx src/importPlots.ts --file plots.json --owner 95 --status approved            (dry run: reads, checks, writes nothing)
 *   tsx src/importPlots.ts --file plots.json --owner 95 --status approved --apply    (inserts, in one transaction)
 *
 * Options: --hide-code true|false (default: hidden, as for any dealer), --limit N, --delay MS (pause between plots, default 0),
 *          --images (after inserting, draw each plot's pictures), --alerts (queue WhatsApp alerts; off because a bulk load would flood them).
 * DATABASE_URL picks the database; without it the local embedded one is used. Plot codes are looked up in our copy of
 * APCRDA's layers (`npm run lps:sync`), so APCRDA is never contacted (spec 2026-12-15-apcrda-local-copy, R3.7).
 */
import { readFileSync } from "node:fs";
import { copyState, loadPlot, loadSnapshot, ZOOMS, normalizeCode, type ApcrdaPlot } from "./apcrda.js";
import { openDb, type Db } from "./db.js";
import { migrate, requireMigrated } from "./migrations.js";
import { FACINGS, normalizeFacing } from "./filters.js";
import { queueAlerts } from "./alerts.js";
import { recordPrice } from "./pricing.js";

interface Row {
  code: string; colony?: string; type: string; facingRaw?: string; pdfSize: number | null; length?: number | null; width?: number | null;
  price: number | null; roads?: string; village?: string; hotspot?: string; map?: string; nature?: string;
}
interface Candidate {
  row: Row; sizeSqYd: number; facing: string; village: string; lat: number | null; lng: number | null; title: string; description: string; notes: string[];
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());

/** Sides named in a facing cell ("NORTH-WESTNORTH", "East-50/South-55 FEETS"), as one of the app's facings. */
export function facingFrom(raw: string): string | null {
  const sides = [...new Set((raw.toUpperCase().match(/NORTH|SOUTH|EAST|WEST/g) ?? []))];
  return sides.length ? normalizeFacing(sides.join("-")) : null;
}

export function describe(r: Row, a: ApcrdaPlot | null): string {
  const parts = [
    r.colony ? `Colony ${r.colony}` : "",
    r.roads ? `Road ${r.roads.replace(/\s*FEETS?$/i, " ft").replace(/^(\d+)$/, "$1 ft")}` : "",
    r.length && r.width ? `${r.length} x ${r.width} ft` : "",
    r.nature ? r.nature : "",
    r.hotspot ? `Near ${r.hotspot.replace(/^[,\s]+|[,\s]+$/g, "")}` : "",
    r.map ? `Map: ${r.map}` : "",
  ].filter(Boolean);
  return parts.join(". ").slice(0, 2000) + (a ? "" : "");
}

async function main() {
  const file = opt("file"); const owner = Number(opt("owner")); const status = opt("status");
  if (!file || !owner || (status !== "approved" && status !== "pending")) {
    console.error("Usage: tsx src/importPlots.ts --file plots.json --owner <user id> --status approved|pending [--apply] [--images] [--alerts] [--limit N] [--delay MS] [--hide-code true|false]");
    process.exit(2);
  }
  const apply = flag("apply"); const delay = Number(opt("delay") ?? 0);
  const hideCode = (opt("hide-code") ?? "true") !== "false";

  const url = process.env.DATABASE_URL;
  const db: Db = await openDb(url, url ? undefined : process.env.PGLITE_DIR || "./.data/pglite");
  if (url) await requireMigrated(db); else await migrate(db, { embedded: true }); // R3.4, R3.5
  console.log(`Database: ${url ? "DATABASE_URL (remote)" : "local embedded"}  |  mode: ${apply ? "APPLY" : "dry run"}  |  status: ${status}  |  hide plot code: ${hideCode}`);

  const user = (await db.query("SELECT id, name, phone, account_type, role FROM users WHERE id = $1", [owner])).rows[0];
  if (!user) throw new Error(`User ${owner} does not exist in this database.`);
  console.log(`Owner ${user.id}: ${user.name} (${user.account_type}, role ${user.role})${user.account_type === "dealer" ? "" : "  <-- not a dealer"}`);

  const { copy } = await copyState(db);
  if (!copy?.counts.plots) throw new Error("There is no copy of APCRDA's layers in this database yet. Run `npm run lps:sync` first.");
  console.log(`APCRDA copy of ${copy.finishedAt}: ${copy.counts.plots} plots`);

  let rows: Row[] = JSON.parse(readFileSync(file, "utf8"));
  const limit = Number(opt("limit") ?? 0); if (limit) rows = rows.slice(0, limit);

  const live = new Set((await db.query(
    "SELECT lower(plot_code) AS c FROM plots WHERE plot_code <> '' AND status IN ('pending','approved') AND availability <> 'sold'")).rows.map((r: any) => r.c));
  const seen = new Map<string, Candidate>();
  const skipped: string[] = []; const flagged: string[] = [];

  for (const row of rows) {
    let code: string;
    try { code = normalizeCode(row.code); } catch { skipped.push(`${row.code}: not a valid plot code`); continue; }
    if (live.has(code.toLowerCase())) { skipped.push(`${code}: already listed on the site`); continue; }
    if (!row.price || !["Residential", "Commercial", "Villa"].includes(row.type)) { skipped.push(`${code}: missing price or type`); continue; }

    let a: ApcrdaPlot | null = null;
    try { a = (await loadPlot(db, code)).plot; } catch (e: any) { if (e?.status !== 404) { skipped.push(`${code}: APCRDA lookup failed (${e?.message})`); continue; } }
    if (delay) await sleep(delay);

    const notes: string[] = [];
    if (!a) notes.push("not found in APCRDA, so no map position or pictures");
    const sizeSqYd = a?.allottedSqYd ? Math.round(a.allottedSqYd) : row.pdfSize;
    if (!sizeSqYd || sizeSqYd < 10) { skipped.push(`${code}: no usable size`); continue; }
    if (a?.allottedSqYd && row.pdfSize && Math.round(a.allottedSqYd) !== row.pdfSize) notes.push(`size: list says ${row.pdfSize}, APCRDA ${Math.round(a.allottedSqYd)}`);
    const facing = facingFrom(row.facingRaw ?? "") ?? a?.suggestedFacing ?? "";
    if (!FACINGS.includes(facing)) { skipped.push(`${code}: no facing in the list or from APCRDA`); continue; }
    const village = row.village ? titleCase(row.village) : a?.village ? a.village.replace(/-\d+$/, "") : "";
    if (village.length < 2) { skipped.push(`${code}: no village`); continue; }
    const type = row.type === "Villa" ? "Residential" : row.type;
    if (row.type === "Villa") notes.push("listed as Villa");

    const cand: Candidate = {
      row, sizeSqYd, facing, village, lat: a?.center?.lat ?? null, lng: a?.center?.lng ?? null,
      title: `${type} plot in ${village}`, description: describe(row, a), notes,
    };
    cand.row = { ...row, code, type };
    const first = seen.get(code);
    if (first) {
      const better = a?.allottedSqYd && Math.round(a.allottedSqYd) === row.pdfSize && !(first.row.pdfSize === Math.round(a.allottedSqYd));
      flagged.push(`${code}: listed twice, kept the ${better ? "later" : "first"} row`);
      if (better) seen.set(code, cand);
    } else seen.set(code, cand);
    for (const n of notes) flagged.push(`${code}: ${n}`);
  }

  const list = [...seen.values()];
  const noPos = list.filter((c) => c.lat == null).length;
  console.log(`\n${rows.length} rows read -> ${list.length} to insert, ${skipped.length} skipped, ${noPos} without a map position`);
  if (skipped.length) console.log("\nSkipped:\n  " + skipped.join("\n  "));
  if (flagged.length) console.log("\nFor review:\n  " + flagged.join("\n  "));
  if (!apply) { console.log("\nDry run only. Nothing was written. Add --apply to insert."); await db.close(); return; }

  // One transaction, on one connection: all the listings go in, or none do.
  const ids = await db.transaction(async (tx) => {
    const out: { id: number; code: string }[] = [];
    for (const c of list) {
      const { rows: [p] } = await tx.query(
        `INSERT INTO plots (owner_id, plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd, landmark, lat, lng, description,
           status, approved_at, approval_authority, approval_number, docs, hide_plot_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'',$9,$10,$11,$12, CASE WHEN $12 = 'approved' THEN now() END, 'CRDA','', '{}'::jsonb, $13) RETURNING id`,
        [owner, c.row.code, c.title, c.village, c.row.type, c.facing, c.sizeSqYd, c.row.price, c.lat, c.lng, c.description, status, hideCode]);
      await recordPrice(tx, p.id, c.row.price!, c.sizeSqYd);
      out.push({ code: c.row.code, id: p.id });
    }
    return out;
  });
  console.log(`\nInserted ${ids.length} plots for user ${owner}.`);

  if (flag("alerts") && status === "approved") for (const p of ids) await queueAlerts(db, p.id);
  if (flag("images")) {
    console.log("Drawing pictures...");
    let n = 0;
    for (const p of ids) {
      for (const zoom of ZOOMS) { try { await loadSnapshot(db, normalizeCode(p.code), zoom); } catch { /* drawn on demand instead */ } if (delay) await sleep(delay); }
      if (++n % 25 === 0) console.log(`  ${n}/${ids.length}`);
    }
  }
  await db.close();
}

if (process.argv[1]?.endsWith("importPlots.ts")) main().catch((e) => { console.error(e); process.exit(1); });
