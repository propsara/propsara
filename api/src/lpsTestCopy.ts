/** Test helper: writes a small copy of the LPS layers straight into the lps_* tables, as a successful sync would. */
import type { Db } from "./db.js";
import { forgetCopy } from "./apcrda.js";
import { toMerc, type CopyCounts, type LegendEntry } from "./lpsStore.js";
import { migrate } from "./migrations.js";

type LatLng = [number, number];
export const LEGEND: LegendEntry[] = [
  { value: "C2- General commercial zone", label: "C2- General commercial zone", fill: [78, 198, 241, 255], outline: [0, 0, 0, 255], outlineWidth: 0.4 },
  { value: "U2- Road reserve zone", label: "U2- Road reserve zone", fill: [255, 255, 255, 255], outline: [0, 0, 0, 255], outlineWidth: 0.4 },
  { value: "R3-Medium to high density zone", label: "R3-Medium to high density zone", fill: [255, 216, 104, 255], outline: [0, 0, 0, 255], outlineWidth: 0.4 },
  { value: "R1-Village planning zone", label: "R1-Village planning zone", fill: [0, 0, 0, 255], fillStyle: "esriSFSBackwardDiagonal", outline: [0, 0, 0, 255], outlineWidth: 0.01 },
];

export interface TestPlot {
  /** Null for a parcel APCRDA gives no code (drawn only). */
  code: string | null; codeOld?: string | null; plotNo?: number | null; category?: string; zone?: string | null; village?: string | null;
  township?: number; sector?: number; colony?: number; block?: number;
  allottedSqYd?: number | null; lengthFt?: number | null; widthFt?: number | null;
  nbr?: [string | null, string | null, string | null, string | null];
  ring: LatLng[]; // closed, [lat, lng]
}
export interface TestFeature { layer: "roads" | "burial" | "water" | "allotted"; name: string | null; kind?: string | null; rings?: LatLng[][]; paths?: LatLng[][] }

/** A closed square ring, [lat, lng], with its south-west corner at the given point. */
export const square = (lat: number, lng: number, d = 0.0002): LatLng[] => [[lat, lng], [lat, lng + d], [lat + d, lng + d], [lat + d, lng], [lat, lng]];

/** The plot the tests know best: 13-535-2974-11-C18, about 22 m × 33 m, a road on its east side. */
export const PLOT_11: TestPlot = {
  code: "13-535-2974-11-C18", codeOld: "11-535-2974-C18", plotNo: 11, category: "C18", zone: "C2- General commercial zone", village: "Thullur",
  township: 13, sector: 119, colony: 535, block: 2974, allottedSqYd: 1000, lengthFt: 104.972766, widthFt: 85.713544,
  nbr: ["13-119-535-2974-10-C18", "15.6 mtr Road", "13-119-535-2974-12-C18", "13-119-535-2974-3-C18"],
  ring: [[16.5033, 80.4545], [16.5033, 80.4547], [16.5036, 80.4547], [16.5036, 80.4545], [16.5033, 80.4545]],
};
export const DEFAULT_PLOTS: TestPlot[] = [
  PLOT_11,
  { ...PLOT_11, code: "13-540-2974-11-C18", codeOld: null, village: "Mandadam", colony: 540, nbr: [null, null, null, null], ring: square(16.52, 80.47) },
  // APCRDA's data spells this zone differently from its legend.
  { ...PLOT_11, code: "13-535-2974-12-C18", plotNo: 12, zone: "U2-Road Reserve Zone", nbr: [null, null, null, null], ring: square(16.5030, 80.4545) },
];
export const DEFAULT_FEATURES: TestFeature[] = [
  // About 150 m east of plot 11, twice (merged), and once without a name (dropped).
  { layer: "allotted", name: "Test Hospital", kind: "Land Allotments", rings: [[[16.5033, 80.4560], [16.5033, 80.4565], [16.5036, 80.4565], [16.5036, 80.4560], [16.5033, 80.4560]]] },
  { layer: "allotted", name: "Test Hospital", kind: "Land Allotments", rings: [square(16.5033, 80.4560, 0.0003)] },
  { layer: "allotted", name: null, kind: null, rings: [square(16.5033, 80.4560)] },
  { layer: "burial", name: "Burial ground", kind: "Thullur", rings: [square(16.5070, 80.4545, 0.0005)] }, // ~ 370 m north
  { layer: "water", name: "Tank", kind: "Thullur", rings: [square(16.5300, 80.4545, 0.001)] }, // ~ 2.9 km north: too far
  { layer: "roads", name: "R&B", paths: [[[16.5032, 80.4500], [16.5032, 80.4600]]] },
];

/** Writes the copy and makes it the one in force. Returns its version. */
export async function insertCopy(db: Db, plots: TestPlot[] = DEFAULT_PLOTS, features: TestFeature[] = DEFAULT_FEATURES, legend: LegendEntry[] = LEGEND): Promise<number> {
  await migrate(db); // creates the tables on a fresh test database; nothing to do on a migrated one
  await db.exec("DELETE FROM lps_plots; DELETE FROM lps_features; DELETE FROM lps_pictures;");
  let ext: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity], maxHalf = 0, objectid = 0;
  for (const p of plots) {
    const pts = p.ring.slice(0, -1);
    const lat = pts.reduce((t, q) => t + q[0], 0) / pts.length, lng = pts.reduce((t, q) => t + q[1], 0) / pts.length;
    const c = toMerc(lat, lng);
    let half = 0, bx = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [la, ln] of p.ring) {
      const m = toMerc(la, ln);
      half = Math.max(half, Math.abs(m.x - c.x), Math.abs(m.y - c.y));
      bx = [Math.min(bx[0], m.x), Math.min(bx[1], m.y), Math.max(bx[2], m.x), Math.max(bx[3], m.y)];
    }
    maxHalf = Math.max(maxHalf, half);
    ext = [Math.min(ext[0], bx[0]), Math.min(ext[1], bx[1]), Math.max(ext[2], bx[2]), Math.max(ext[3], bx[3])];
    const [n, e, s, w] = p.nbr ?? [null, null, null, null];
    await db.query(
      `INSERT INTO lps_plots (objectid, code, code_old, plot_no, category, zone, village, township, sector, colony, block, allotted_sq_yd, length_ft, width_ft,
         nbr_n, nbr_e, nbr_s, nbr_w, rings, lat, lng, cx, cy, half, minx, miny, maxx, maxy)
       VALUES ($23,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20,$21,$22,$24,$25,$26,$27,$28)`,
      [p.code, p.codeOld ?? null, p.plotNo ?? null, p.category ?? null, p.zone ?? null, p.village ?? null, p.township ?? null, p.sector ?? null,
        p.colony ?? null, p.block ?? null, p.allottedSqYd ?? null, p.lengthFt ?? null, p.widthFt ?? null, n, e, s, w, JSON.stringify([p.ring]), lat, lng, c.x, c.y, ++objectid, half, ...bx]);
  }
  for (const f of features) {
    const parts = f.rings ?? f.paths ?? [];
    const ms = parts.flat().map(([la, ln]) => toMerc(la, ln));
    await db.query("INSERT INTO lps_features (layer, name, kind, geom, minx, miny, maxx, maxy) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)",
      [f.layer, f.name, f.kind ?? null, JSON.stringify(f.rings ? { rings: f.rings } : { paths: f.paths }),
        Math.min(...ms.map((m) => m.x)), Math.min(...ms.map((m) => m.y)), Math.max(...ms.map((m) => m.x)), Math.max(...ms.map((m) => m.y))]);
  }
  const counts: CopyCounts = {
    plots: plots.length, codes: plots.filter((p) => p.code).length, uncoded: plots.filter((p) => !p.code).length, noOutline: 0, roads: features.filter((f) => f.layer === "roads").length, burial: features.filter((f) => f.layer === "burial").length,
    water: features.filter((f) => f.layer === "water").length, allotted: features.filter((f) => f.layer === "allotted").length,
    duplicates: 0, extent: plots.length ? ext : null, maxHalfSize: Math.ceil(maxHalf),
  };
  const id = (await db.query<{ id: number }>(
    "INSERT INTO lps_sync (source, ok, finished_at, counts, legend) VALUES ('test', true, now(), $1::jsonb, $2::jsonb) RETURNING id",
    [JSON.stringify(counts), JSON.stringify(legend)])).rows[0].id;
  forgetCopy(db);
  return id;
}

/** Reads a PNG's width and height from its header. */
export function pngSize(buf: Buffer): { width: number; height: number } {
  if (!buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error("not a PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
