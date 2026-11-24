import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { UNITS, convert, emi, fmtNum, rupees, stampDuty, type UnitKey } from "../units";

type Tab = "units" | "stamp" | "emi";
const TABS: [Tab, string][] = [["units", "Land units"], ["stamp", "Stamp duty"], ["emi", "Loan EMI"]];

const num = (s: string) => (s.trim() === "" ? 0 : Number(s));

function UnitConverter({ initial }: { initial: number }) {
  const [value, setValue] = useState(initial ? String(initial) : "200");
  const [from, setFrom] = useState<UnitKey>("sqyd");
  const v = num(value);
  return (
    <div className="panel">
      <h2>Land unit converter</h2>
      <p className="muted">Sellers quote in gajam, cents, guntas or acres. Enter any one and see them all.</p>
      <div className="filters" style={{ marginBottom: 16 }}>
        <div><label htmlFor="u-val">Area</label><input id="u-val" type="number" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} /></div>
        <div><label htmlFor="u-from">Unit</label>
          <select id="u-from" value={from} onChange={(e) => setFrom(e.target.value as UnitKey)}>{UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</select></div>
      </div>
      <dl className="kv">{UNITS.map((u) => (<><dt key={u.key + "t"}>{u.label}</dt><dd key={u.key + "d"}>{fmtNum(convert(v, from, u.key))}</dd></>))}</dl>
      <p className="muted" style={{ marginTop: 12 }}>1 acre = 4,840 sq.yd = 40 guntas = 100 cents. 1 cent = 48.4 sq.yd. 1 gunta = 121 sq.yd.</p>
    </div>
  );
}

const PRESETS = {
  ap: { label: "Andhra Pradesh (indicative)", stamp: 5, transfer: 1.5, reg: 0.5 },
  custom: { label: "Custom rates", stamp: 5, transfer: 1.5, reg: 0.5 },
} as const;

function StampDuty({ initialPrice }: { initialPrice: number }) {
  const [price, setPrice] = useState(initialPrice ? String(initialPrice) : "5000000");
  const [govt, setGovt] = useState("");
  const [preset, setPreset] = useState<keyof typeof PRESETS>("ap");
  const [rates, setRates] = useState({ stamp: "5", transfer: "1.5", reg: "0.5" });
  const pick = (k: keyof typeof PRESETS) => { setPreset(k); setRates({ stamp: String(PRESETS[k].stamp), transfer: String(PRESETS[k].transfer), reg: String(PRESETS[k].reg) }); };
  const r = stampDuty(num(price), num(govt), num(rates.stamp), num(rates.transfer), num(rates.reg));
  return (
    <div className="panel">
      <h2>Stamp duty and registration cost</h2>
      <p className="muted">Estimate what you will pay on top of the price. Duty is charged on the higher of the sale price and the government (registered) value.</p>
      <div className="filters" style={{ marginBottom: 16 }}>
        <div><label htmlFor="s-price">Sale price (₹)</label><input id="s-price" type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        <div><label htmlFor="s-govt">Government value (₹, optional)</label><input id="s-govt" type="number" min={0} value={govt} onChange={(e) => setGovt(e.target.value)} /></div>
        <div><label htmlFor="s-pre">Rates</label>
          <select id="s-pre" value={preset} onChange={(e) => pick(e.target.value as keyof typeof PRESETS)}>{Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></div>
      </div>
      <div className="filters" style={{ marginBottom: 16 }}>
        <div><label htmlFor="s-st">Stamp duty %</label><input id="s-st" type="number" min={0} step="0.1" value={rates.stamp} onChange={(e) => { setPreset("custom"); setRates({ ...rates, stamp: e.target.value }); }} /></div>
        <div><label htmlFor="s-tr">Transfer duty %</label><input id="s-tr" type="number" min={0} step="0.1" value={rates.transfer} onChange={(e) => { setPreset("custom"); setRates({ ...rates, transfer: e.target.value }); }} /></div>
        <div><label htmlFor="s-rg">Registration fee %</label><input id="s-rg" type="number" min={0} step="0.1" value={rates.reg} onChange={(e) => { setPreset("custom"); setRates({ ...rates, reg: e.target.value }); }} /></div>
      </div>
      <dl className="kv">
        <dt>Duty charged on</dt><dd>{rupees(r.base)}</dd>
        <dt>Stamp duty</dt><dd>{rupees(r.stamp)}</dd>
        <dt>Transfer duty</dt><dd>{rupees(r.transfer)}</dd>
        <dt>Registration fee</dt><dd>{rupees(r.reg)}</dd>
        <dt>Total duties and fees</dt><dd>{rupees(r.total)}</dd>
        <dt>Total cost to you</dt><dd>{rupees(r.allIn)}</dd>
      </dl>
      <p className="muted" style={{ marginTop: 12 }}>Indicative only. Rates change and vary by state, area and buyer. Confirm the current rates and government value with the sub-registrar office or your document writer before you pay.</p>
    </div>
  );
}

function Emi({ initialPrice }: { initialPrice: number }) {
  const [price, setPrice] = useState(initialPrice ? String(initialPrice) : "5000000");
  const [down, setDown] = useState("20");
  const [rate, setRate] = useState("9");
  const [years, setYears] = useState("15");
  const loan = Math.max(0, num(price) * (1 - num(down) / 100));
  const r = emi(loan, num(rate), num(years));
  return (
    <div className="panel">
      <h2>Loan EMI calculator</h2>
      <p className="muted">See the monthly instalment before you decide how much to borrow.</p>
      <div className="filters" style={{ marginBottom: 16 }}>
        <div><label htmlFor="e-price">Plot price (₹)</label><input id="e-price" type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        <div><label htmlFor="e-down">Down payment %</label><input id="e-down" type="number" min={0} max={100} value={down} onChange={(e) => setDown(e.target.value)} /></div>
        <div><label htmlFor="e-rate">Interest % per year</label><input id="e-rate" type="number" min={0} step="0.1" value={rate} onChange={(e) => setRate(e.target.value)} /></div>
        <div><label htmlFor="e-years">Tenure (years)</label><input id="e-years" type="number" min={1} max={40} value={years} onChange={(e) => setYears(e.target.value)} /></div>
      </div>
      <dl className="kv">
        <dt>Loan amount</dt><dd>{rupees(loan)}</dd>
        <dt>Down payment</dt><dd>{rupees(num(price) - loan)}</dd>
        <dt>Monthly EMI</dt><dd>{rupees(r.emi)}</dd>
        <dt>Total interest</dt><dd>{rupees(r.interest)}</dd>
        <dt>Total repayment</dt><dd>{rupees(r.total)}</dd>
      </dl>
      <p className="muted" style={{ marginTop: 12 }}>Estimate only. Banks set the rate, tenure and eligibility. Plot loans usually carry a slightly higher rate than home loans.</p>
    </div>
  );
}

export default function Tools() {
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.find(([k]) => k === sp.get("tab"))?.[0] ?? "units") as Tab;
  const price = Number(sp.get("price")) || 0;
  const size = Number(sp.get("size")) || 0;
  return (
    <section><div className="wrap"><div className="narrow" style={{ maxWidth: 720 }}>
      <h1>Buyer tools</h1>
      <p className="muted">Quick calculators for the numbers every plot buyer needs.</p>
      <div className="seg" role="tablist" aria-label="Tool" style={{ marginBottom: 20 }}>
        {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""}
          onClick={() => setSp({ tab: k, ...(price ? { price: String(price) } : {}), ...(size ? { size: String(size) } : {}) }, { replace: true })}>{l}</button>)}
      </div>
      <div style={{ textAlign: "left" }}>
        {tab === "units" && <UnitConverter initial={size} />}
        {tab === "stamp" && <StampDuty initialPrice={price} />}
        {tab === "emi" && <Emi initialPrice={price} />}
      </div>
    </div></div></section>
  );
}
