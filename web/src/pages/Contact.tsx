import { LeadForm } from "../components/bits";
import { SITE, waLink } from "../config";

export default function Contact() {
  return (
    <section><div className="wrap">
      <h1>Contact us</h1>
      <p><a className="btn alt" href={`tel:${SITE.phone}`}>Call {SITE.phone}</a>{" "}
        <a className="btn wa" target="_blank" rel="noopener noreferrer" href={waLink("Hi SaraProps")}>Chat on WhatsApp</a></p>
      <h2 style={{ marginTop: 24 }}>Send a message</h2>
      <LeadForm path="/enquiries" submitLabel="Send message" extra={(g) => ({ message: g("message") })}>
        <div><label htmlFor="ct-msg">Message</label><textarea id="ct-msg" name="message" rows={4} maxLength={1000} /></div>
      </LeadForm>
    </div></section>
  );
}
