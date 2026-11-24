import { LeadForm } from "../components/bits";

export default function Requirement() {
  return (
    <section><div className="wrap">
      <h1>Submit a buyer requirement</h1>
      <p className="muted">Can't find the right plot? Tell us what you're looking for and we'll get back to you.</p>
      <LeadForm path="/requirements" submitLabel="Submit requirement"
        extra={(g) => ({ email: g("email"), requirement: g("requirement"), budgetMax: g("budgetMax") ? Number(g("budgetMax")) : null })}>
        <div><label htmlFor="rq-email">Email (optional)</label><input id="rq-email" name="email" type="email" maxLength={200} /></div>
        <div><label htmlFor="rq-budget">Max budget in ₹ (optional)</label><input id="rq-budget" name="budgetMax" type="number" min={1} /></div>
        <div><label htmlFor="rq-req">Requirement</label>
          <textarea id="rq-req" name="requirement" rows={4} required minLength={5} maxLength={1500} placeholder="e.g. East-facing 200 sq.yd residential plot near the Secretariat" /></div>
      </LeadForm>
    </div></section>
  );
}
