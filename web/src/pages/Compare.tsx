import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, photoUrl, useApcrdaEnabled, useApcrdaPicture, useGet } from "../api";
import { Loading } from "../components/bits";
import PlotArt from "../components/PlotArt";
import { FairChip, DropTag } from "../components/Pricing";
import { useCompare } from "../compare";
import { convert, fmtNum } from "../units";
import { DOC_KEYS, inr, type ApcrdaResult, type Plot } from "../types";

interface Row { label: string; cells: ReactNode[]; keys: (string | number)[]; best?: boolean[] }

const bestMin = (nums: number[]) => nums.map((n) => n === Math.min(...nums));
const bestMax = (nums: number[]) => nums.map((n) => n === Math.max(...nums));

export default function Compare() {
  const [sp, setSp] = useSearchParams();
  const { ids: picked, remove, clear } = useCompare();
  const idsParam = sp.get("ids") ?? picked.join(",");
  const apcrdaOn = useApcrdaEnabled();
  const pic = useApcrdaPicture();
  const { data, error } = useGet<Plot[]>(idsParam ? `/plots/compare?ids=${encodeURIComponent(idsParam)}` : null);
  const [diffOnly, setDiffOnly] = useState(false);
  const [official, setOfficial] = useState<Record<string, ApcrdaResult["plot"] | null>>({});

  // Facing from the road side and nearby allotments, when APCRDA lookup is on and the plot has a code.
  useEffect(() => {
    if (!apcrdaOn || !data) return;
    let live = true;
    for (const p of data) {
      if (!p.plotCode || p.plotCode in official) continue;
      api<ApcrdaResult>("GET", `/apcrda/${encodeURIComponent(p.plotCode)}`).then(
        (r) => live && setOfficial((o) => ({ ...o, [p.plotCode]: r.plot })), () => live && setOfficial((o) => ({ ...o, [p.plotCode]: null })));
    }
    return () => { live = false; };
  }, [apcrdaOn, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const t = (f: (p: Plot) => ReactNode, key: (p: Plot) => string | number = (p) => String(f(p))) => ({ cells: data.map(f), keys: data.map(key) });
    const r: Row[] = [
      { label: "Total price", ...t((p) => <b>{inr(p.totalPrice)}</b>, (p) => p.totalPrice), best: bestMin(data.map((p) => p.totalPrice)) },
      { label: "Price per sq.yd", ...t((p) => `₹${p.pricePerSqYd.toLocaleString("en-IN")}`, (p) => p.pricePerSqYd), best: bestMin(data.map((p) => p.pricePerSqYd)) },
      { label: "Price check", ...t((p) => (p.fairPrice ? <FairChip p={p} /> : <span className="muted">Not enough listings</span>), (p) => p.fairPrice?.label ?? "-") },
      { label: "Recent price drop", ...t((p) => (p.priceDrop ? <DropTag p={p} /> : "No"), (p) => p.priceDrop?.pct ?? 0) },
      { label: "Size", ...t((p) => `${fmtNum(p.sizeSqYd)} sq.yd`, (p) => p.sizeSqYd), best: bestMax(data.map((p) => p.sizeSqYd)) },
      { label: "In other units", ...t((p) => `${fmtNum(convert(p.sizeSqYd, "sqyd", "sqft"))} sq.ft · ${fmtNum(convert(p.sizeSqYd, "sqyd", "cent"))} cents`, (p) => p.sizeSqYd) },
      { label: "Type", ...t((p) => p.type) },
      { label: "Facing (seller)", ...t((p) => p.facing) },
      { label: "Village", ...t((p) => p.village) },
      { label: "Near", ...t((p) => p.landmark || "—") },
      { label: "Plot code", ...t((p) => p.plotCode || "—") },
      { label: "Approval", ...t((p) => (p.approvalAuthority ? `${p.approvalAuthority}${p.verifiedApproval ? " ✔ verified" : " (declared)"}` : "None given"), (p) => `${p.approvalAuthority}${p.verifiedApproval}`) },
      { label: "Owner", ...t((p) => (p.verifiedOwner ? "✔ Verified" : "Not verified"), (p) => String(p.verifiedOwner)) },
      { label: "Documents", ...t((p) => {
        const declared = DOC_KEYS.filter((k) => p.docs[k] || p.verifiedDocs[k]).length, verified = DOC_KEYS.filter((k) => p.verifiedDocs[k]).length;
        return `${declared} of ${DOC_KEYS.length}${verified ? ` (${verified} verified)` : ""}`;
      }, (p) => DOC_KEYS.filter((k) => p.docs[k] || p.verifiedDocs[k]).length),
      best: bestMax(data.map((p) => DOC_KEYS.filter((k) => p.docs[k] || p.verifiedDocs[k]).length)) },
      { label: "Listed", ...t((p) => new Date(p.createdAt).toLocaleDateString("en-IN"), (p) => p.createdAt.slice(0, 10)) },
    ];
    if (apcrdaOn) {
      const o = (p: Plot) => official[p.plotCode];
      r.splice(8, 0,
        { label: "Facing (from road side)", ...t((p) => (o(p)?.suggestedFacing ?? "—"), (p) => o(p)?.suggestedFacing ?? "-") },
        { label: "Road width", ...t((p) => { const w = o(p)?.roadSides.map((s) => s.widthM).filter(Boolean); return w?.length ? `${Math.max(...(w as number[]))} m` : "—"; },
          (p) => Math.max(0, ...((o(p)?.roadSides.map((s) => s.widthM ?? 0)) ?? [0]))) },
        { label: "Nearest allotment", ...t((p) => { const a = o(p)?.allocations[0]; return a ? `${a.name}, ${a.distanceM === 0 ? "adjoining" : `${a.distanceM} m`}` : "—"; }, (p) => o(p)?.allocations[0]?.distanceM ?? -1) });
    }
    return r;
  }, [data, apcrdaOn, official]);

  const shown = diffOnly ? rows.filter((r) => new Set(r.keys).size > 1) : rows;
  const removeOne = (id: number) => {
    remove(id);
    const next = (idsParam.split(",").filter(Boolean)).filter((x) => Number(x) !== id);
    setSp(next.length ? { ids: next.join(",") } : {}, { replace: true });
  };

  return (
    <section><div className="wrap">
      <div className="meta"><h1>Compare plots</h1>
        {data && data.length > 1 && <label className="checkrow" style={{ margin: 0 }}><input type="checkbox" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} /> Show only the differences</label>}</div>
      {!idsParam ? (
        <p className="muted">No plots picked yet. Tick <b>Compare</b> on up to 4 plots, then come back here. <Link to="/search">Browse plots</Link></p>
      ) : !data ? <Loading error={error} /> : data.length === 0 ? (
        <p className="muted">Those plots are no longer listed. <Link to="/search" onClick={clear}>Browse plots</Link></p>
      ) : (<>
        {data.length === 1 && <div className="alert" style={{ marginBottom: 12 }}>Pick at least one more plot to compare. <Link to="/search">Browse plots</Link></div>}
        <div className="cmp-scroll">
          <table className="cmp-table">
            <thead><tr><th />{data.map((p) => (
              <th key={p.id}>
                <div className="cmp-thumb">{p.coverPhotoId ? <img src={photoUrl(p.coverPhotoId)} alt="" />
                  : pic && /^[0-9A-Za-z-]{6,30}$/.test(p.plotCode) ? <img src={pic(`/api/apcrda/${encodeURIComponent(p.plotCode)}/snapshot?zoom=medium`)} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <PlotArt id={p.id} />}</div>
                <Link to={`/plots/${p.id}`}>{p.title}</Link>
                <div><button className="link" onClick={() => removeOne(p.id)}>Remove</button></div>
              </th>))}</tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.label}><th scope="row">{r.label}</th>{r.cells.map((c, i) => <td key={i} className={r.best?.[i] && new Set(r.keys).size > 1 ? "best" : ""}>{c}</td>)}</tr>))}</tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>Highlighted cells are the best value in that row (lowest price, largest size, most documents). Asking prices are the sellers' own.</p>
      </>)}
    </div></section>
  );
}
