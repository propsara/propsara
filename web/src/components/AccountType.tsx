import type { AccountType } from "../types";

/** "I am a Dealer / Owner". Uncontrolled radios (name=accountType) for the sign-up form, or controlled when value and onChange are given. */
export default function AccountTypePicker({ value, onChange, defaultValue = "dealer", disabled = false }: {
  value?: AccountType; onChange?: (v: AccountType) => void; defaultValue?: AccountType; disabled?: boolean;
}) {
  const controlled = value !== undefined;
  const opt = (v: AccountType, title: string, hint: string) => (
    <label className="acct-opt">
      <input type="radio" name="accountType" value={v} disabled={disabled}
        {...(controlled ? { checked: value === v, onChange: () => onChange?.(v) } : { defaultChecked: defaultValue === v })} />
      <span><b>{title}</b><small>{hint}</small></span>
    </label>
  );
  return (
    <fieldset className="acct-type">
      <legend>I am a</legend>
      <div className="acct-opts">
        {opt("dealer", "Dealer", "I sell plots for others")}
        {opt("owner", "Owner", "I am selling my own plot")}
      </div>
    </fieldset>
  );
}
