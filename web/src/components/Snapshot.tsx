import { useState } from "react";
import { apiUrl, copyDate } from "../api";
import type { ApcrdaPlot } from "../types";

const across = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

/** Plan view of the area at three zoom levels, drawn by our server from its copy of APCRDA's records, with this plot marked on top. */
export default function Snapshot({ plot, copiedAt }: { plot: ApcrdaPlot; copiedAt?: string }) {
  const copy = copiedAt ? `, copy of ${copyDate(copiedAt)}` : "";
  const shots = plot.snapshots ?? [];
  const [zoom, setZoom] = useState<string>("medium");
  const [err, setErr] = useState("");
  const [failed, setFailed] = useState(false);
  const s = shots.find((x) => x.zoom === zoom) ?? shots[0];
  if (!s) return null;
  const src = apiUrl(s.path);
  const points = s.polygonPx.map((p) => p.join(",")).join(" ");
  const cx = s.polygonPx.reduce((a, p) => a + p[0], 0) / s.polygonPx.length;
  const cy = s.polygonPx.reduce((a, p) => a + p[1], 0) / s.polygonPx.length;
  const wide = s.zoom !== "near"; // the plot is tiny in wider views, so mark it with a ring

  async function download() {
    setErr("");
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = s.width; c.height = s.height + 34;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      g.beginPath();
      s.polygonPx.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = "rgba(184,134,31,.35)"; g.fill();
      g.lineWidth = 3; g.strokeStyle = "#d4a937"; g.stroke();
      if (wide) { g.beginPath(); g.arc(cx, cy, 16, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = "#d4a937"; g.stroke(); }
      g.fillStyle = "#2a2112"; g.fillRect(0, s.height, s.width, 34);
      g.fillStyle = "#fff"; g.font = "600 15px system-ui, sans-serif"; g.textBaseline = "middle";
      g.fillText(`${plot.plotCode} · ${s.label.toLowerCase()} view, about ${across(s.groundWidthM)} across · drawn by PropSara from APCRDA records${copy} · indicative`, 12, s.height + 17);
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
      if (!blob) throw new Error("Could not create the image");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `plot-${plot.plotCode}-${s.zoom}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch { setErr("Could not save the image. Try again."); }
  }

  return (
    <div>
      <div className="seg" role="tablist" aria-label="Map zoom" style={{ margin: "0 0 10px" }}>
        {shots.map((x) => (
          <button key={x.zoom} type="button" role="tab" aria-selected={x.zoom === s.zoom} className={x.zoom === s.zoom ? "on" : ""}
            onClick={() => { setZoom(x.zoom); setFailed(false); }}>{x.label}</button>))}
      </div>
      {failed ? <div className="panel muted">The map picture is not available right now.</div> : (
        <div className="snap">
          <img key={s.zoom} src={src} alt={`Plan view around plot ${plot.plotCode} drawn from APCRDA records, ${s.label.toLowerCase()} zoom`} width={s.width} height={s.height} onError={() => setFailed(true)} />
          <svg viewBox={`0 0 ${s.width} ${s.height}`} aria-hidden="true">
            <polygon points={points} />
            {wide && <circle cx={cx} cy={cy} r="16" />}
          </svg>
        </div>)}
      <div className="hint" style={{ alignItems: "center" }}>
        <button type="button" className="btn alt sm" onClick={download} disabled={failed}>Download picture</button>
        <span className="muted">About {across(s.groundWidthM)} across. Drawn by PropSara from APCRDA's LPS records{copy}; the marked plot is yours to check on site.</span>
      </div>
      {err && <div className="alert" role="alert" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}
