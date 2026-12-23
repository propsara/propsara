import { Link } from "react-router-dom";
import { FairChip } from "./Pricing";
import Icon from "./Icon";
import { PlotThumb, useReach } from "./PlotCard";
import { inr, type Plot } from "../types";
import { T, useT } from "../i18n";

/** The plot selected on the search map, over the map's bottom-left corner: in full map, and in the map view on phones (`compact`).
 * Spec 2026-12-16-search-full-map, R2.4–R2.6. */
export default function PlotPanel({ plot: p, compact, onClose, ref }: {
  plot: Plot; compact: boolean; onClose(): void; ref?: (el: HTMLDivElement | null) => void;
}) {
  const { t } = useT();
  const { reach, reaching, reachMsg } = useReach(p);
  return (
    <div ref={ref} className={"pp" + (compact ? " compact" : "")} role="region" aria-label={t("Selected plot")}>
      <button type="button" className="pp-close" onClick={onClose} aria-label={t("Close")} title={t("Close")}><Icon name="close" size={16} /></button>
      {/* The picture opens the plot for a mouse or a finger; keyboards and screen readers have the View plot button. */}
      <Link to={`/plots/${p.id}`} className="pp-pic" tabIndex={-1} aria-hidden="true"><div className="rimg"><PlotThumb plot={p} /></div></Link>
      <div className="pp-body">
        <h3 className="pp-title">{p.title}</h3>
        <div className="pp-price"><b>{inr(p.totalPrice)}</b><span>₹{p.pricePerSqYd.toLocaleString("en-IN")}/{t("sq.yd")}</span></div>
        <p className="pp-meta">{p.sizeSqYd.toLocaleString("en-IN")} {t("sq.yd")} · {p.facing} facing</p>
        {!compact && p.fairPrice && <div className="rbadges"><FairChip p={p} /></div>}
        <div className="pp-actions">
          <Link className="btn" to={`/plots/${p.id}`}><T>View plot</T></Link>
          <button type="button" className="btn alt icon" disabled={reaching} onClick={() => void reach("call")} aria-label={`${t("Call the seller")}: ${p.title}`} title={t("Call the seller")}><Icon name="phone" size={18} /></button>
          <button type="button" className="btn alt icon" disabled={reaching} onClick={() => void reach("wa")} aria-label={`${t("WhatsApp the seller")}: ${p.title}`} title={t("WhatsApp the seller")}><Icon name="whatsapp" size={18} /></button>
        </div>
        {reachMsg && <p className="pp-meta pp-error" role="status">{reachMsg}</p>}
      </div>
    </div>
  );
}
