import { useSearchParams } from "react-router-dom";
import { LeadForm } from "../components/bits";
import Icon from "../components/Icon";
import { SITE, waLink } from "../config";

export default function Contact() {
  const [sp, setSp] = useSearchParams();
  const plot = sp.get("topic") === "plot";

  const wa = waLink("Hi SaraProps, I'd like some help with plots.");
  return (
    <>
      <section className="contact-hero"><div className="wrap">
        <div className="kicker">Contact</div>
        <h1>Talk to {SITE.seller}</h1>
        <p className="muted">Questions about a plot, its documents or its price? Reach us the way that suits you, or send a message and we will call back.</p>
      </div></section>

      <section className="contact-body"><div className="wrap">
        <div className="contact-grid">
          <aside className="contact-info">
            <div className="dcard">
              <h2>Get in touch</h2>
              <ul className="contact-list">
                <li><a href={`tel:${SITE.phone}`}><span className="ci"><Icon name="phone" size={20} /></span>
                  <span><b>Call us</b><small>{SITE.phone}</small></span></a></li>
                <li><a href={wa} target="_blank" rel="noopener noreferrer"><span className="ci wa"><Icon name="whatsapp" size={20} /></span>
                  <span><b>WhatsApp</b><small>Chat and share plot details or photos</small></span></a></li>
                <li><a href={`mailto:${SITE.email}`}><span className="ci"><Icon name="mail" size={20} /></span>
                  <span><b>Email</b><small>{SITE.email}</small></span></a></li>
              </ul>
            </div>
            <div className="dcard">
              <h2>How we can help</h2>
              <ul className="ticks">
                <li><Icon name="check" size={16} /> Find a plot by village, size, facing or budget</li>
                <li><Icon name="check" size={16} /> Check a plot code against APCRDA records</li>
                <li><Icon name="check" size={16} /> Walk you through documents and approvals</li>
                <li><Icon name="check" size={16} /> Compare asking prices with similar plots</li>
              </ul>
              <p className="muted tiny" style={{ margin: 0 }}>Listings are indicative. Always verify documents before you pay.</p>
            </div>
          </aside>

          <div className="dcard contact-form">
            <div className="seg" role="tablist" aria-label="Topic">
              <button type="button" role="tab" aria-selected={!plot} className={!plot ? "on" : ""} onClick={() => setSp({}, { replace: true })}>Send a message</button>
              <button type="button" role="tab" aria-selected={plot} className={plot ? "on" : ""} onClick={() => setSp({ topic: "plot" }, { replace: true })}>I'm looking for a plot</button>
            </div>
            {plot ? (<>
              <h2>Tell us what you need</h2>
              <p className="muted">Can't find the right plot? Describe it and we will get back to you.</p>
              <LeadForm key="plot" path="/requirements" submitLabel="Submit requirement"
                extra={(g) => ({ email: g("email"), requirement: g("requirement"), budgetMax: g("budgetMax") ? Number(g("budgetMax")) : null })}>
                <div className="row2">
                  <div><label htmlFor="rq-email">Email (optional)</label><input id="rq-email" name="email" type="email" maxLength={200} /></div>
                  <div><label htmlFor="rq-budget">Max budget in ₹ (optional)</label><input id="rq-budget" name="budgetMax" type="number" min={1} /></div>
                </div>
                <div><label htmlFor="rq-req">What are you looking for?</label>
                  <textarea id="rq-req" name="requirement" rows={4} required minLength={5} maxLength={1500} placeholder="e.g. East-facing 200 sq.yd residential plot near the Secretariat" /></div>
              </LeadForm>
            </>) : (<>
              <h2>Send us a message</h2>
              <p className="muted">Leave your number and we will call or WhatsApp you.</p>
              <LeadForm key="msg" path="/enquiries" submitLabel="Send message" extra={(g) => ({ message: g("message") })}>
                <div><label htmlFor="ct-msg">Message</label><textarea id="ct-msg" name="message" rows={4} maxLength={1000} /></div>
              </LeadForm>
            </>)}
          </div>
        </div>
      </div></section>
    </>
  );
}
