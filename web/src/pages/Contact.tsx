import { useSearchParams } from "react-router-dom";
import { LeadForm } from "../components/bits";
import Icon from "../components/Icon";
import { SITE, waLink } from "../config";

export default function Contact() {
  const [sp, setSp] = useSearchParams();
  const plot = sp.get("topic") === "plot";

  return (
    <section><div className="wrap"><div className="narrow">
      <h1>Contact us</h1>
      <p style={{ marginBottom: 20 }}>
        <a className="btn alt" href={`tel:${SITE.phone}`}><Icon name="phone" size={16} /> Call {SITE.phone}</a>{" "}
        <a className="btn alt" href={`mailto:${SITE.email}`}><Icon name="mail" size={16} /> Email {SITE.email}</a>{" "}
        <a className="btn wa" target="_blank" rel="noopener noreferrer" href={waLink("Hi SaraProps")}><Icon name="whatsapp" size={16} /> Chat on WhatsApp</a>
      </p>

      <div className="seg" role="tablist" aria-label="Topic" style={{ marginBottom: 20 }}>
        <button type="button" role="tab" aria-selected={!plot} className={!plot ? "on" : ""} onClick={() => setSp({}, { replace: true })}>Send a message</button>
        <button type="button" role="tab" aria-selected={plot} className={plot ? "on" : ""} onClick={() => setSp({ topic: "plot" }, { replace: true })}>I'm looking for a plot</button>
      </div>

      {plot ? (<>
        <p className="muted">Can't find the right plot? Tell us what you need and we'll get back to you.</p>
        <LeadForm key="plot" path="/requirements" submitLabel="Submit requirement"
          extra={(g) => ({ email: g("email"), requirement: g("requirement"), budgetMax: g("budgetMax") ? Number(g("budgetMax")) : null })}>
          <div><label htmlFor="rq-email">Email (optional)</label><input id="rq-email" name="email" type="email" maxLength={200} /></div>
          <div><label htmlFor="rq-budget">Max budget in ₹ (optional)</label><input id="rq-budget" name="budgetMax" type="number" min={1} /></div>
          <div><label htmlFor="rq-req">What are you looking for?</label>
            <textarea id="rq-req" name="requirement" rows={4} required minLength={5} maxLength={1500} placeholder="e.g. East-facing 200 sq.yd residential plot near the Secretariat" /></div>
        </LeadForm>
      </>) : (
        <LeadForm key="msg" path="/enquiries" submitLabel="Send message" extra={(g) => ({ message: g("message") })}>
          <div><label htmlFor="ct-msg">Message</label><textarea id="ct-msg" name="message" rows={4} maxLength={1000} /></div>
        </LeadForm>
      )}
    </div></div></section>
  );
}
