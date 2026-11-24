// Land measures used in India. Everything converts through square yards (gajam).
// 1 sq.yd = 9 sq.ft = 0.83612736 sq.m; 1 cent = 48.4 sq.yd; 1 gunta = 121 sq.yd; 1 acre = 4840 sq.yd (40 guntas, 100 cents).
export const UNITS = [
  { key: "sqyd", label: "Sq. yards (gajam)", perSqYd: 1 },
  { key: "sqft", label: "Sq. feet", perSqYd: 9 },
  { key: "sqm", label: "Sq. metres", perSqYd: 0.83612736 },
  { key: "cent", label: "Cents", perSqYd: 1 / 48.4 },
  { key: "gunta", label: "Guntas", perSqYd: 1 / 121 },
  { key: "acre", label: "Acres", perSqYd: 1 / 4840 },
] as const;
export type UnitKey = (typeof UNITS)[number]["key"];

const per = (k: UnitKey) => UNITS.find((u) => u.key === k)!.perSqYd;
export const convert = (value: number, from: UnitKey, to: UnitKey) => (value / per(from)) * per(to);

export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "-";
  if (n >= 100) return Math.round(n).toLocaleString("en-IN");
  return n.toLocaleString("en-IN", { maximumFractionDigits: n >= 1 ? 2 : 4 });
}

/** Monthly instalment for a reducing-balance loan. */
export function emi(principal: number, annualRatePct: number, years: number) {
  const n = Math.round(years * 12);
  if (principal <= 0 || n <= 0) return { emi: 0, total: 0, interest: 0 };
  const r = annualRatePct / 12 / 100;
  const m = r === 0 ? principal / n : (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  return { emi: m, total: m * n, interest: m * n - principal };
}

/** Duties are charged on the higher of the sale price and the government (registered) value. */
export function stampDuty(price: number, govtValue: number, stampPct: number, transferPct: number, regPct: number) {
  const base = Math.max(price, govtValue || 0);
  const stamp = (base * stampPct) / 100, transfer = (base * transferPct) / 100, reg = (base * regPct) / 100;
  const total = stamp + transfer + reg;
  return { base, stamp, transfer, reg, total, allIn: price + total };
}

export const rupees = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
