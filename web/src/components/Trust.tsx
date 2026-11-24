import { convert, fmtNum } from "../units";
import { DOC_KEYS, DOC_LABELS, type Plot } from "../types";

/** The plot's size in the other measures buyers think in. */
export function SizeUnits({ sqYd }: { sqYd: number }) {
  return (
    <p className="muted">
      = {fmtNum(convert(sqYd, "sqyd", "sqft"))} sq.ft · {fmtNum(convert(sqYd, "sqyd", "cent"))} cents · {fmtNum(convert(sqYd, "sqyd", "gunta"))} guntas · {fmtNum(convert(sqYd, "sqyd", "acre"))} acres
    </p>
  );
}

export const isVerified = (p: Pick<Plot, "verifiedOwner" | "verifiedApproval">) => p.verifiedOwner || p.verifiedApproval;

/** Approval and document status. "Verified" appears only when SaraProps has checked it. */
export function Trust({ plot: p }: { plot: Plot }) {
  const declared = DOC_KEYS.filter((k) => p.docs[k] || p.verifiedDocs[k]).length;
  return (
    <div className="panel trust">
      <h3>Verification</h3>
      <ul className="checks">
        <li className={p.verifiedOwner ? "ok" : "no"}>
          <b>{p.verifiedOwner ? "✔ Verified owner" : "Owner not yet verified"}</b>
        </li>
        <li className={p.verifiedApproval ? "ok" : p.approvalAuthority ? "maybe" : "no"}>
          {p.approvalAuthority ? (<>
            <b>{p.verifiedApproval ? "✔ " : ""}{p.approvalAuthority} approval{p.approvalNumber ? ` · No. ${p.approvalNumber}` : ""}</b>
            <span>{p.verifiedApproval ? "Checked by SaraProps" : p.approvalAuthority === "CRDA" && !p.approvalNumber ? "LPS plot with a plot number, so CRDA approved by default. Approval number not yet checked" : "Declared by the seller, not yet verified"}</span>
          </>) : <b>No approval details given</b>}
        </li>
      </ul>
      <h3 style={{ marginTop: 16 }}>Documents ({declared}/{DOC_KEYS.length})</h3>
      <ul className="checks">
        {DOC_KEYS.map((k) => {
          const v = p.verifiedDocs[k], d = p.docs[k];
          return (
            <li key={k} className={v ? "ok" : d ? "maybe" : "no"}>
              <b>{v ? "✔ " : ""}{DOC_LABELS[k]}</b>
              <span>{v ? "Checked by SaraProps" : d ? "Seller says available" : "Not provided"}</span>
            </li>);
        })}
      </ul>
      <p className="muted" style={{ marginTop: 12 }}>Always ask to see the originals, and confirm with the sub-registrar or a local advocate before you pay any advance.</p>
    </div>
  );
}
