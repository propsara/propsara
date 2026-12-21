import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openDb, type Db } from "./db.js";
import { snapshotFrame, tileBbox } from "./apcrda.js";
import { blankTile, frameSvg, levelOfDetail, loadFrame, renderFrame, svgToPng, zoneStyle, STYLE, type FrameData, type FrameOptions } from "./lpsRender.js";
import { insertCopy, LEGEND, PLOT_11, pngSize, square } from "./lpsTestCopy.js";
import { Resvg } from "@resvg/resvg-js";

const dbs: Db[] = [];
after(async () => { for (const d of dbs) await d.close(); });

const near = snapshotFrame(PLOT_11.ring, "near")!;
const DATA: FrameData = {
  plots: [
    { plotNo: 11, zone: "C2- General commercial zone", rings: [PLOT_11.ring] },
    { plotNo: 12, zone: "u2-road   reserve ZONE", rings: [square(16.5030, 80.4545)] },
    { plotNo: 13, zone: "Z9- Something new", rings: [square(16.5036, 80.4549)] },
    { plotNo: 0, zone: "U2- Road reserve zone", rings: [square(16.5030, 80.4549)] }, // road reserves have plot number 0
  ],
  features: [
    { layer: "allotted", name: "School <A&B>", geom: { rings: [square(16.5033, 80.4555, 0.0008)] } },
    { layer: "roads", name: null, geom: { paths: [[[16.5032, 80.4500], [16.5032, 80.4600]]] } },
  ],
};
const opts = (o: Partial<FrameOptions> = {}): FrameOptions => ({
  bbox: near.bbox, width: 800, height: 600, plotNumbers: true, names: true, transparent: false, legend: LEGEND, ...o,
});

test("R4.3 R5.3 level of detail: plot outlines up close, filled plots when wide", () => {
  for (const zoom of ["near", "medium"] as const) assert.equal(levelOfDetail(snapshotFrame(PLOT_11.ring, zoom)!.bbox, 800), "close", zoom);
  assert.equal(levelOfDetail(snapshotFrame(PLOT_11.ring, "far")!.bbox, 800), "wide");
  for (const z of [16, 17, 18, 19]) assert.equal(levelOfDetail(tileBbox(z, 0, 0), 256), "close", `z${z}`);
  for (const z of [14, 15]) assert.equal(levelOfDetail(tileBbox(z, 0, 0), 256), "wide", `z${z}`);
});

test("R7.5 zones take the LPS legend colours as copied, with a relaxed match and an outline for unknown zones", () => {
  assert.deepEqual(zoneStyle(LEGEND, "C2- General commercial zone"), { fill: "rgb(78,198,241)", hatch: null, stroke: "rgb(0,0,0)", strokeWidth: 0.4 * 96 / 72 });
  assert.equal(zoneStyle(LEGEND, "u2-road   reserve ZONE").fill, "rgb(255,255,255)", "case and spacing are ignored");
  assert.deepEqual(zoneStyle(LEGEND, "Z9- Something new"), { fill: null, hatch: null, stroke: STYLE.unknownZone, strokeWidth: 0.5 });
  assert.deepEqual(zoneStyle(LEGEND, null), { fill: null, hatch: null, stroke: STYLE.unknownZone, strokeWidth: 0.5 });
  const translucent = [{ ...LEGEND[0], fill: [78, 198, 241, 128] }];
  assert.equal(zoneStyle(translucent, LEGEND[0].value).fill, "rgba(78,198,241,0.502)");

  const svg = frameSvg(DATA, opts());
  assert.match(svg, /fill="rgb\(78,198,241\)" stroke="rgb\(0,0,0\)"/);
  assert.match(svg, /fill="rgb\(255,255,255\)"/);
  assert.match(svg, new RegExp(`fill="none" stroke="${STYLE.unknownZone}"`));
});

test("R7.5 D12 a zone with neither a fill nor an outline is not drawn at any zoom; one with a fill but no outline keeps an edge up close", () => {
  const legend = LEGEND.map((e) => e.value === "U2- Road reserve zone" ? { ...e, fill: [240, 240, 240, 0], outline: null, outlineWidth: null } : e);
  const noEdge = legend.map((e) => e.value === "C2- General commercial zone" ? { ...e, outline: null, outlineWidth: null } : e);
  assert.deepEqual(zoneStyle(legend, "U2- Road reserve zone"), { fill: null, hatch: null, stroke: null, strokeWidth: 0 });
  assert.deepEqual(zoneStyle(legend, "Z9- Something new"), { fill: null, hatch: null, stroke: STYLE.unknownZone, strokeWidth: 0.5 }, "unknown zones keep their outline");
  assert.equal(zoneStyle(noEdge, "C2- General commercial zone").stroke, STYLE.unknownZone);

  const road = { plotNo: 0, zone: "U2- Road reserve zone", rings: [square(16.5030, 80.4549)] };
  const svgOf = (o: Partial<FrameOptions>, lg = legend) => frameSvg({ plots: [road], features: [] }, opts({ legend: lg, ...o }));
  const wide = snapshotFrame(PLOT_11.ring, "far")!.bbox;
  for (const o of [{}, { bbox: wide }, { transparent: true, plotNumbers: false, names: false }]) {
    assert.ok(!/<path d="M/.test(svgOf(o)), `nothing drawn for the road reserve: ${JSON.stringify(o)}`);
  }
  assert.match(svgOf({}, LEGEND), /fill="rgb\(255,255,255\)"/, "with a fill it is drawn as before");
  const edged = frameSvg({ plots: [{ ...road, zone: "C2- General commercial zone" }], features: [] }, opts({ legend: noEdge }));
  assert.match(edged, new RegExp(`fill="rgb\\(78,198,241\\)" stroke="${STYLE.unknownZone}"`));
});

test("R4.1 R4.2 close pictures have plot numbers, allotted names (escaped) and the source line", () => {
  const svg = frameSvg(DATA, opts({ credit: "Drawn by PropSara from APCRDA LPS records" }));
  assert.match(svg, /<text[^>]*>11<\/text>/);
  assert.ok(!/>0<\/text>/.test(svg), "plot number 0 is not a label");
  assert.match(svg, /School &lt;A&amp;B&gt;/);
  assert.ok(!svg.includes("<A&B>"));
  assert.match(svg, /Drawn by PropSara from APCRDA LPS records/);
  assert.match(svg, new RegExp(`<rect width="800" height="600" fill="${STYLE.background}"/>`));
  // Wider pictures keep names but not plot numbers.
  const medium = frameSvg(DATA, opts({ plotNumbers: false }));
  assert.ok(!/>11<\/text>/.test(medium));
  assert.match(medium, /School/);
});

test("R5.2 tiles carry no text at all and no background", () => {
  const tile = frameSvg(DATA, opts({ width: 256, height: 256, plotNumbers: false, names: false, transparent: true }));
  assert.ok(!tile.includes("<text"), "no plot numbers, codes or names on tiles");
  assert.ok(!tile.includes("<rect"), "transparent");
  assert.match(tile, /<path /);
});

test("R4.3 wide frames fill plots by zone without outlines, so blocks and streets show as they are", () => {
  // Found on real data: block outlines (convex hulls) drew diagonal lines across streets and left white boxes.
  const far = snapshotFrame(PLOT_11.ring, "far")!;
  const [lat, lng] = PLOT_11.ring[0];
  const data: FrameData = { features: [], plots: [
    { plotNo: 1, zone: "C2- General commercial zone", rings: [square(lat, lng, 0.003)] },
    { plotNo: 2, zone: "C2- General commercial zone", rings: [square(lat, lng + 0.003, 0.003)] }, // its neighbour
    { plotNo: 3, zone: "Z9- Something new", rings: [square(lat + 0.004, lng, 0.003)] },             // a zone not in the legend
  ] };
  const svg = frameSvg(data, opts({ bbox: far.bbox, plotNumbers: false, names: false }));
  assert.match(svg, /<path d="[^"]*" fill="rgb\(78,198,241\)" stroke="none"/, "filled, no outline");
  assert.match(svg, /fill="none" stroke="#6b5f4a"/, "a zone with no fill keeps its outline");
  const img = new Resvg(svg).render();
  const close = new Resvg(frameSvg(data, opts({ plotNumbers: false, names: false }))).render();
  assert.ok(img.width === 800 && close.width === 800);
  assert.match(frameSvg(data, opts({ plotNumbers: false, names: false })), /fill="rgb\(78,198,241\)" stroke="rgb\(0,0,0\)"/, "close frames keep outlines");
});

test("R4.2 D10 hatched zones are drawn as lines in their colour, not a solid fill", () => {
  // Found comparing with the LPS app: villages (esriSFSBackwardDiagonal, black) were filled solid black.
  const far = snapshotFrame(PLOT_11.ring, "far")!;
  const [lat, lng] = PLOT_11.ring[0];
  const data: FrameData = { features: [], plots: [
    { plotNo: 1, zone: "R1-Village planning zone", rings: [square(lat, lng, 0.004)] },
    { plotNo: 2, zone: "R1-Village planning zone", rings: [square(lat, lng + 0.004, 0.004)] },
  ] };
  for (const bbox of [far.bbox, near.bbox]) {
    const svg = frameSvg(data, opts({ bbox, plotNumbers: false, names: false, transparent: true }));
    assert.equal(svg.match(/<pattern /g)?.length, 1, "one pattern per hatch and colour");
    assert.match(svg, /<defs><pattern id="h0" patternUnits="userSpaceOnUse" width="8" height="8"><path d="M0 0L8 8[^"]*" stroke="rgb\(0,0,0\)"/);
    assert.match(svg, /fill="url\(#h0\)"/);
    assert.ok(!/fill="rgb\(0,0,0\)"/.test(svg), "not filled solid");
  }
  // In the PNG, a village covering the whole frame is part lines, part see-through.
  const all: FrameData = { features: [], plots: [{ plotNo: 1, zone: "R1-Village planning zone", rings: [square(lat - 0.05, lng - 0.05, 0.1)] }] };
  const tile = new Resvg(frameSvg(all, opts({ bbox: far.bbox, plotNumbers: false, names: false, transparent: true }))).render();
  const px = tile.pixels; let ink = 0, clear = 0;
  for (let y = 100; y < 132; y++) for (let x = 100; x < 132; x++) (px[(y * tile.width + x) * 4 + 3] > 128 ? ink++ : clear++);
  assert.ok(ink > 20 && clear > 100, `lines with gaps between them (ink ${ink}, clear ${clear})`);
  assert.equal(zoneStyle(LEGEND, "R1-Village planning zone").hatch, "backward");
  assert.equal(zoneStyle(LEGEND, "C2- General commercial zone").hatch, null, "solid, and copies made before D10 are solid too");
});

test("R4.1 pictures and tiles are PNGs of the right size", () => {
  assert.deepEqual(pngSize(svgToPng(frameSvg(DATA, opts()))), { width: 800, height: 600 });
  assert.deepEqual(pngSize(blankTile()), { width: 256, height: 256 });
  assert.equal(blankTile(), blankTile(), "made once");
});

test("R4.3 frames read the plots in view, close or wide", async () => {
  const db = await openDb(undefined, undefined); dbs.push(db);
  const plots = Array.from({ length: 6 }, (_, i) => ({ ...PLOT_11, code: `13-535-2974-${i + 1}-C18`, plotNo: i + 1, ring: square(16.5033, 80.4545 + i * 0.0003) }));
  await insertCopy(db, plots, []);
  const close = await loadFrame(db, near.bbox);
  assert.ok(close.plots.length >= 1);
  const far = snapshotFrame(PLOT_11.ring, "far")!;
  const wide = await loadFrame(db, far.bbox);
  assert.equal(wide.plots.length, 6);
  const png = await renderFrame(db, opts({ bbox: far.bbox, plotNumbers: false }));
  assert.deepEqual(pngSize(png), { width: 800, height: 600 });
});

test("R4.2 R5.2 large parcels are found by their box, drawn under the plots, and shown in wide views", async () => {
  const db = await openDb(undefined, undefined); dbs.push(db);
  // A 1.1 km park with no code, whose centre is far outside a close frame on its western edge, and a plot inside that frame.
  const park = { code: null, plotNo: null, zone: "R3-Medium to high density zone", colony: undefined, block: undefined, ring: square(16.50, 80.4545, 0.01) };
  const plot = { ...PLOT_11, ring: square(16.5050, 80.4546) };
  await insertCopy(db, [park, plot], []);
  const frame = snapshotFrame(plot.ring, "near")!;
  const close = await loadFrame(db, frame.bbox);
  assert.deepEqual(close.plots.map((p) => p.big), [true, false], "the park is found though its centre is outside, and comes first");
  const svg = frameSvg(close, opts({ bbox: frame.bbox }));
  assert.ok(svg.indexOf("rgb(255,216,104)") < svg.indexOf("rgb(78,198,241)"), "the park is drawn before (under) the plot");
  const wide = await loadFrame(db, snapshotFrame(plot.ring, "far")!.bbox);
  assert.deepEqual(wide.plots.map((p) => p.big), [true, false], "wide views show the park under the plot too");
});
