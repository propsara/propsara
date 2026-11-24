import { useState } from "react";
import { apiUrl } from "../api";
import type { ApcrdaPlot } from "../types";

/** APCRDA's plan view of the area, with this plot outlined on top. */
export default function Snapshot({ plot }: { plot: ApcrdaPlot }) {
  const s = plot.snapshot;
  const [err, setErr] = useState("");
  const [failed, setFailed] = useState(false);
  if (!s) return null;
  const src = apiUrl(s.path);
  const points = s.polygonPx.map((p) => p.join(",")).join(" ");

  async function download() {
    setErr("");
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = s!.width; c.height = s!.height + 34;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      g.beginPath();
      s!.polygonPx.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = "rgba(29,75,156,.25)"; g.fill();
      g.lineWidth = 3; g.strokeStyle = "#d4a937"; g.stroke();
      g.fillStyle = "#0b2f3a"; g.fillRect(0, s!.height, s!.width, 34);
      g.fillStyle = "#fff"; g.font = "600 15px system-ui, sans-serif"; g.textBaseline = "middle";
      g.fillText(`${plot.plotCode} · plan view from APCRDA GIS · indicative only · SaraProps`, 12, s!.height + 17);
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
      if (!blob) throw new Error("Could not create the image");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `plot-${plot.plotCode}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch { setErr("Could not save the image. Try again."); }
  }

  if (failed) return <div className="panel muted">The map picture is not available right now.</div>;
  return (
    <div>
      <div className="snap">
        <img src={src} alt={`APCRDA plan view around plot ${plot.plotCode}`} width={s.width} height={s.height} onError={() => setFailed(true)} />
        <svg viewBox={`0 0 ${s.width} ${s.height}`} aria-hidden="true"><polygon points={points} /></svg>
      </div>
      <div className="hint" style={{ alignItems: "center" }}>
        <button type="button" className="btn alt sm" onClick={download}>Download picture</button>
        <span className="muted">Plan view from APCRDA GIS. The outlined plot is yours to check on site.</span>
      </div>
      {err && <div className="alert" role="alert" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}
