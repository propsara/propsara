import { OFFICIAL_LINKS, apcrdaViewerLink } from "../config";
import type { Plot } from "../types";
import { T } from "../i18n";

/**
 * Where a buyer can check this plot themselves on the government's own sites. Links only: the
 * documents stay with the government (owner names, deeds and ID numbers are never copied here),
 * so there is nothing personal to leak and nothing that can go stale.
 */
export default function VerifyOfficially({ plot }: { plot: Plot }) {
  const rows: { label: string; hint: string; href: string }[] = [];
  if (plot.lat != null && plot.lng != null) {
    rows.push({ label: "APCRDA interactive map", hint: "See the plot and its layout on APCRDA's own map.", href: apcrdaViewerLink(plot.lat, plot.lng) });
  }
  rows.push({ label: "APCRDA", hint: "Layout and plot approvals, and the capital region's master plan.", href: OFFICIAL_LINKS.apcrda });
  if (plot.approvalAuthority === "RERA") {
    rows.push({ label: "AP RERA", hint: plot.approvalNumber ? `Search the project with the number the seller gave: ${plot.approvalNumber}.` : "Search the project's registration.", href: OFFICIAL_LINKS.rera });
  }
  rows.push({ label: "Land records (Meebhoomi)", hint: "Look up the survey record, and check the owner's name matches the seller.", href: OFFICIAL_LINKS.landRecords });
  rows.push({ label: "Registrations and stamps", hint: "Order an Encumbrance Certificate to see any loans or earlier sales on the plot.", href: OFFICIAL_LINKS.registration });

  return (
    <div className="dcard" id="verify-officially">
      <h2><T>Check it on the official sites</T></h2>
      <p className="muted">We don't host ownership papers. Look them up yourself on the government's sites and compare them with what the seller shows you.</p>
      <ul className="official-links">
        {rows.map((r) => (
          <li key={r.label}>
            <a href={r.href} target="_blank" rel="noopener noreferrer"><b>{r.label}</b> ↗</a>
            <span className="muted">{r.hint}</span>
          </li>))}
      </ul>
      <p className="muted">General information only, not legal advice. Have a local advocate check the papers before you pay.</p>
    </div>
  );
}
