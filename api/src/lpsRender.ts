/**
 * Draws plan-view pictures and map tiles from our copy of APCRDA's LPS layers (spec 2026-12-15-apcrda-local-copy, design section 6).
 *
 * Frames are Web Mercator boxes. Every frame draws the plots themselves: close frames with outlines and
 * numbers, wide frames filled by zone without outlines, so blocks and streets show as they are (D9). Plots
 * take the fill and outline of their zone in the LPS legend exactly as copied (R7.5). Tiles never carry text (R5.2).
 */
import { Resvg } from "@resvg/resvg-js";
import { fileURLToPath } from "node:url";
import type { Db } from "./db.js";
import { BIG_HALF_SIZE, toMerc, type LegendEntry } from "./lpsStore.js";

const FONT_FILE = fileURLToPath(new URL("../assets/fonts/NotoSans-Regular.ttf", import.meta.url));
const FONT_FAMILY = "Noto Sans";

/** Plot outlines are drawn when a pixel covers at most this many metres; wider frames fill plots without them. */
export const PLOT_MPP_MAX = 3;
/**
 * Bump whenever the drawing changes. It is part of tile URLs and stored-picture keys, so browsers (which keep
 * tiles for a week) and stored pictures pick up the new drawing without waiting for the next sync.
 */
export const RENDER_VERSION = 4;
const MIN_LABEL_PX = 16;
const NAME_MIN_PX = 40;

/** Styles for the layers that are not in the LPS plot legend. They follow the LPS app's general look. */
export const STYLE = {
  background: "#f7f5ef",
  unknownZone: "#6b5f4a",
  road: "#8a8a8a",
  water: { fill: "#a9d3f0", stroke: "#7fb5dc" },
  burial: { fill: "#b9b1a5", stroke: "#8f877b" },
  allotted: { fill: "#f6c88f", stroke: "#d59a52" },
  label: "#2b2b2b",
} as const;

export type Bbox = [number, number, number, number];
type LatLng = [number, number];

export interface FrameData {
  /** Large parcels (parks, reserves, road reserves) come first, so the plots are drawn on top of them. */
  plots: { plotNo: number | null; zone: string | null; rings: LatLng[][]; big?: boolean }[];
  features: { layer: string; name: string | null; geom: { rings?: LatLng[][]; paths?: LatLng[][] } }[];
}

export interface FrameOptions {
  bbox: Bbox;
  width: number;
  height: number;
  /** Plot numbers (close pictures only). */
  plotNumbers: boolean;
  /** Names of allotted lands (pictures, never tiles). */
  names: boolean;
  /** No background: for map tiles. */
  transparent: boolean;
  legend: LegendEntry[];
  /** Small source line in the bottom corner of pictures (R7.4). */
  credit?: string;
}

export const levelOfDetail = (bbox: Bbox, width: number): "close" | "wide" =>
  (bbox[2] - bbox[0]) / width <= PLOT_MPP_MAX ? "close" : "wide";

// ---------- zone colours ----------
export type Hatch = "backward" | "forward" | "horizontal" | "vertical" | "cross" | "diagonal-cross";
/** `stroke` is null only for a zone that is not drawn at all (D12). */
export interface ZoneStyle { fill: string | null; hatch: Hatch | null; stroke: string | null; strokeWidth: number }
const HATCHES: Record<string, Hatch> = {
  esriSFSBackwardDiagonal: "backward", esriSFSForwardDiagonal: "forward", esriSFSHorizontal: "horizontal",
  esriSFSVertical: "vertical", esriSFSCross: "cross", esriSFSDiagonalCross: "diagonal-cross",
};
/** A legend entry's fill pattern (D10): a hatch, "none" for no fill, or null for solid (also when not recorded). */
export const fillPattern = (style: string | null | undefined): Hatch | "none" | null =>
  !style ? null : HATCHES[style] ?? (style === "esriSFSNull" || style === "esriSFSHollow" ? "none" : null);
/** Hatch lines on an 8 px tile (8 divides 256, so hatches line up across map tiles). */
const HATCH_PATHS: Record<Hatch, string> = {
  backward: "M0 0L8 8M-1 7L1 9M7 -1L9 1",
  forward: "M0 8L8 0M-1 1L1 -1M7 9L9 7",
  horizontal: "M0 4H8",
  vertical: "M4 0V8",
  cross: "M0 4H8M4 0V8",
  "diagonal-cross": "M0 0L8 8M-1 7L1 9M7 -1L9 1M0 8L8 0M-1 1L1 -1M7 9L9 7",
};
const loose = (s: string) => s.toLowerCase().replace(/\s+/g, "");
const css = (c: number[] | null | undefined) =>
  !c || c.length < 3 || (c.length > 3 && c[3] === 0) ? null
    : c.length > 3 && c[3] < 255 ? `rgba(${c[0]},${c[1]},${c[2]},${Math.round((c[3] / 255) * 1000) / 1000})` : `rgb(${c[0]},${c[1]},${c[2]})`;
export const cssColor = css;

const matchers = new WeakMap<LegendEntry[], (zone: string | null) => LegendEntry | null>();
/** Exact match on the legend value, then ignoring case and spacing, else nothing (design section 6). */
export function legendMatcher(legend: LegendEntry[]): (zone: string | null) => LegendEntry | null {
  let m = matchers.get(legend);
  if (!m) {
    const exact = new Map(legend.map((e) => [e.value, e]));
    const relaxed = new Map<string, LegendEntry>();
    for (const e of legend) if (!relaxed.has(loose(e.value))) relaxed.set(loose(e.value), e);
    m = (zone) => (zone == null ? null : exact.get(zone) ?? relaxed.get(loose(zone)) ?? null);
    matchers.set(legend, m);
  }
  return m;
}

/**
 * D12: a legend zone with neither a fill nor an outline (road reserves, since 17 Dec 2026) is drawn as nothing,
 * as in the LPS app, and is left out of the map legend.
 */
export function drawsNothing(e: LegendEntry): boolean {
  return (fillPattern(e.fillStyle) === "none" || css(e.fill) == null) && css(e.outline) == null;
}

export function zoneStyle(legend: LegendEntry[], zone: string | null): ZoneStyle {
  const e = legendMatcher(legend)(zone);
  if (!e) return { fill: null, hatch: null, stroke: STYLE.unknownZone, strokeWidth: 0.5 };
  if (drawsNothing(e)) return { fill: null, hatch: null, stroke: null, strokeWidth: 0 };
  const pattern = fillPattern(e.fillStyle);
  // ArcGIS widths are in points; at least half a pixel so outlines stay visible when zoomed out. A zone with a fill
  // but no outline gets the fallback colour, so close frames still show where each plot ends.
  return {
    fill: pattern === "none" ? null : css(e.fill), hatch: pattern === "none" ? null : pattern,
    stroke: css(e.outline) ?? STYLE.unknownZone, strokeWidth: Math.max(0.5, ((e.outlineWidth ?? 0.4) * 96) / 72),
  };
}

// ---------- reading the copy ----------

/**
 * What a frame needs: ordinary parcels by their centre (padded by the large-parcel size), the few large parcels
 * by their bounding box (largest first, so the plots on them are drawn on top), and the other layers.
 */
export async function loadFrame(db: Db, bbox: Bbox): Promise<FrameData> {
  const [minx, miny, maxx, maxy] = bbox;
  const p = BIG_HALF_SIZE;
  const plots = (await db.query<{ plot_no: number | null; zone: string | null; rings: LatLng[][]; big: boolean }>(
    `SELECT plot_no, zone, rings, half > ${BIG_HALF_SIZE} AS big FROM lps_plots
     WHERE (half > ${BIG_HALF_SIZE} AND maxx >= $1 AND minx <= $2 AND maxy >= $3 AND miny <= $4)
        OR (half <= ${BIG_HALF_SIZE} AND cx BETWEEN $5 AND $6 AND cy BETWEEN $7 AND $8)
     ORDER BY half DESC`,
    [minx, maxx, miny, maxy, minx - p, maxx + p, miny - p, maxy + p],
  )).rows.map((r) => ({ plotNo: r.plot_no, zone: r.zone, rings: r.rings, big: r.big }));
  const features = (await db.query<FrameData["features"][number]>(
    "SELECT layer, name, geom FROM lps_features WHERE maxx >= $1 AND minx <= $2 AND maxy >= $3 AND miny <= $4 ORDER BY id",
    [minx, maxx, miny, maxy])).rows;
  return { plots, features };
}

// ---------- drawing ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The frame as SVG. Pure, so tests can inspect it. */
export function frameSvg(data: FrameData, o: FrameOptions): string {
  const [minx, miny, maxx, maxy] = o.bbox;
  const sx = o.width / (maxx - minx), sy = o.height / (maxy - miny);
  const px = ([lat, lng]: LatLng): [number, number] => { const m = toMerc(lat, lng); return [(m.x - minx) * sx, (maxy - m.y) * sy]; };
  const pathOf = (parts: LatLng[][], close: boolean) => parts.map((part) => {
    const pts = part.map(px);
    return pts.length ? `M${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}${close ? "Z" : ""}` : "";
  }).join("");
  const boxOf = (parts: LatLng[][]) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const part of parts) for (const pt of part) { const [x, y] = px(pt); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  const mpp = (maxx - minx) / o.width;

  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}">`];
  if (!o.transparent) out.push(`<rect width="${o.width}" height="${o.height}" fill="${STYLE.background}"/>`);

  // Water, burial grounds and allotted lands under the plots; roads over them.
  const areas = (layer: "water" | "burial" | "allotted") => {
    const s = STYLE[layer];
    for (const f of data.features) if (f.layer === layer && f.geom.rings) {
      out.push(`<path d="${pathOf(f.geom.rings, true)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="1" fill-rule="evenodd"/>`);
    }
  };
  areas("water"); areas("burial"); areas("allotted");

  // Plots or blocks, grouped by zone so each style is written once.
  const groups = new Map<string, string[]>();
  // Wide frames fill plots without outlines: at several metres a pixel, outlines would hide the fills, and
  // neighbouring plots of a zone merge into blocks. A zone missing from the legend keeps its outline so it stays
  // visible; a legend zone with neither a fill nor an outline is not drawn at all (D12).
  const outlines = levelOfDetail(o.bbox, o.width) === "close";
  // Hatched zones (D10) fill with a pattern of lines in their colour, with nothing between the lines.
  const patterns = new Map<string, string>();
  const fillOf = (s: ZoneStyle) => {
    if (!s.fill || !s.hatch) return s.fill;
    const key = `${s.hatch}|${s.fill}`;
    if (!patterns.has(key)) patterns.set(key, `<pattern id="h${patterns.size}" patternUnits="userSpaceOnUse" width="8" height="8"><path d="${HATCH_PATHS[s.hatch]}" stroke="${s.fill}" stroke-width="1" fill="none"/></pattern>`);
    return `url(#h${[...patterns.keys()].indexOf(key)})`;
  };
  const add = (zone: string | null, d: string) => {
    const s = zoneStyle(o.legend, zone);
    if (!s.stroke) return; // D12: drawn as nothing
    const fill = fillOf(s);
    const key = outlines || !fill
      ? `fill="${fill ?? "none"}" stroke="${s.stroke}" stroke-width="${r1(s.strokeWidth)}"`
      : `fill="${fill}" stroke="none"`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(d);
  };
  const flush = () => {
    for (const [style, ds] of groups) out.push(`<path d="${ds.join("")}" ${style} fill-rule="evenodd" stroke-linejoin="round"/>`);
    groups.clear();
  };
  // Large parcels first, then ordinary plots on top.
  for (const p of data.plots) if (p.big) add(p.zone, pathOf(p.rings, true));
  flush();
  for (const p of data.plots) if (!p.big) add(p.zone, pathOf(p.rings, true));
  flush();
  if (patterns.size) out.splice(o.transparent ? 1 : 2, 0, `<defs>${[...patterns.values()].join("")}</defs>`);

  const roadWidth = Math.max(1, Math.min(4, 6 / mpp));
  for (const f of data.features) if (f.layer === "roads" && (f.geom.paths ?? f.geom.rings)) {
    out.push(`<path d="${pathOf(f.geom.paths ?? f.geom.rings!, false)}" fill="none" stroke="${STYLE.road}" stroke-width="${r1(roadWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  const texts: string[] = [];
  if (o.plotNumbers) {
    for (const p of data.plots) {
      if (p.plotNo == null || p.plotNo <= 0 || !p.rings[0]?.length) continue; // road reserves and the like have 0
      const b = boxOf([p.rings[0]]);
      const side = Math.min(b.w, b.h);
      if (side < MIN_LABEL_PX || b.x1 < 0 || b.y1 < 0 || b.x0 > o.width || b.y0 > o.height) continue;
      const size = r1(Math.max(7, Math.min(11, side / 2.5)));
      texts.push(`<text x="${r1(b.cx)}" y="${r1(b.cy + size * 0.35)}" font-size="${size}" text-anchor="middle" fill="${STYLE.label}">${p.plotNo}</text>`);
    }
  }
  if (o.names) {
    for (const f of data.features) {
      if (f.layer !== "allotted" || !f.name || !f.geom.rings) continue;
      const b = boxOf(f.geom.rings);
      if (b.w < NAME_MIN_PX) continue;
      texts.push(`<text x="${r1(b.cx)}" y="${r1(b.cy)}" font-size="11" text-anchor="middle" fill="${STYLE.label}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(f.name.slice(0, 60))}</text>`);
    }
  }
  if (texts.length) out.push(`<g font-family="${FONT_FAMILY}">${texts.join("")}</g>`);

  if (o.credit) {
    const w = Math.ceil(o.credit.length * 5.3) + 12; // Noto Sans at 10 px averages about 5.3 px a character
    out.push(`<rect x="${o.width - w}" y="${o.height - 17}" width="${w}" height="17" fill="#fff" fill-opacity="0.85"/>`);
    out.push(`<text x="${o.width - 6}" y="${o.height - 5}" font-family="${FONT_FAMILY}" font-size="10" text-anchor="end" fill="#444">${esc(o.credit)}</text>`);
  }
  out.push("</svg>");
  return out.join("");
}

export function svgToPng(svg: string): Buffer {
  const r = new Resvg(svg, { font: { fontFiles: [FONT_FILE], loadSystemFonts: false, defaultFontFamily: FONT_FAMILY } });
  return Buffer.from(r.render().asPng());
}

/** Reads the frame from the copy and draws it as a PNG. */
export async function renderFrame(db: Db, o: FrameOptions): Promise<Buffer> {
  const data = await loadFrame(db, o.bbox);
  return svgToPng(frameSvg(data, o));
}

let emptyTile: Buffer | null = null;
/** One shared transparent 256 × 256 tile for areas the copy does not cover (R5.5). */
export function blankTile(): Buffer {
  return (emptyTile ??= svgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'));
}
