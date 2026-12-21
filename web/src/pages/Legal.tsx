import { Link } from "react-router-dom";
import { SITE } from "../config";

const UPDATED = "6 December 2026";

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section><div className="wrap legal">
      <h1>{title}</h1>
      <p className="muted">Last updated {UPDATED}</p>
      {children}
    </div></section>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <p>{SITE.name} ("we", "us") lists plots in the Amaravati capital region. This page explains what we collect, why, who sees it, and how you can have it deleted. Questions: <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.</p>

      <h2>What we collect</h2>
      <ul>
        <li><b>Your account:</b> name, mobile number, an optional email address, your password (stored only as a one-way hash), and whether you sell as a dealer or as an owner.</li>
        <li><b>Listings you post:</b> the plot's details, price, location, the photos you upload, and which approval and documents you say you hold. We record the documents you <i>declare</i>; we do not collect copies of them.</li>
        <li><b>Enquiries and requirements:</b> the name, phone number, optional email and message you enter when you contact a seller or tell us what you are looking for, and when you agreed to be contacted.</li>
        <li><b>Saved searches and alerts:</b> your filters and the number we send alerts to, plus any browser notification setting you switch on.</li>
        <li><b>Activity:</b> which sellers' numbers you revealed, and a count of views on each listing. Plot prices are kept with their history.</li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To run your account and show your listings to buyers once they are approved.</li>
        <li>To pass your enquiry to the seller, and to contact you about it by phone, WhatsApp or email.</li>
        <li>To verify your mobile number and email, send alerts you asked for, and keep the site safe from misuse.</li>
      </ul>

      <h2>Who can see it</h2>
      <ul>
        <li><b>Buyers</b> see a listing and the seller's name. A seller's phone number is shown only to signed-in users.</li>
        <li><b>Sellers</b> see the name, phone number and message of people who enquire about their plots.</li>
        <li><b>Our team</b> sees accounts, listings and enquiries to review listings and help users.</li>
        <li><b>Service providers</b> that run the site for us: web hosting and our database, an email-sending service, and map and font providers (OpenStreetMap map tiles and Google Fonts load from their servers, which see your device's address). Plot details, plan views and the LPS plot overlay come from our own copy of APCRDA's public records, so APCRDA receives nothing from your visit.</li>
        <li>We do not sell your personal information.</li>
      </ul>

      <h2>How long we keep it</h2>
      <p>For as long as your account exists. When you delete your account, your profile, listings, photos, enquiries sent or received, saved searches and notification settings are removed. Short-lived technical backups may take a little longer to expire.</p>

      <h2>Your choices</h2>
      <ul>
        <li>Edit your details, or <b>delete your account</b> in My account, Profile, Delete account. See also <Link to="/delete-account">how to request deletion without signing in</Link>.</li>
        <li>Stop alerts by deleting the saved search or switching notifications off in your browser or phone settings.</li>
        <li>Ask to see, correct or remove anything we hold about you by writing to <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.</li>
      </ul>

      <h2>Security and children</h2>
      <p>Connections to the site are encrypted, and passwords are never stored in plain text. No system is perfectly secure, so use a strong password. The service is for adults; we do not knowingly collect information from children.</p>

      <h2>Grievances and your rights (India)</h2>
      <p>Under India's Digital Personal Data Protection Act, 2023 you may ask to access, correct or erase your personal data, withdraw consent, and complain about how it is handled. Write to our grievance contact at <a href={`mailto:${SITE.email}?subject=Privacy%20request`}>{SITE.email}</a> with "Privacy request" in the subject. We aim to reply within 30 days. If you are not satisfied you may approach the Data Protection Board of India once it is operating.</p>

      <h2>Changes</h2>
      <p>If we change this policy we update the date above. Material changes will be shown on the site.</p>
    </Page>
  );
}

export function Terms() {
  return (
    <Page title="Terms of use">
      <p>By using {SITE.name} you agree to these terms. If you do not agree, please do not use the site or app.</p>

      <h2>What {SITE.name} is</h2>
      <p>A place to find and list plots. Listings are placed by sellers and dealers. Unless a listing says otherwise, we are not a party to any sale, and we do not guarantee any listing, price, approval or document. Information is indicative only and is not legal, financial or investment advice. <b>Check the papers with the authorities and a local advocate before you pay anything.</b></p>

      <h2>Not a government service</h2>
      <p>{SITE.name} is an independent service. It is not run by, endorsed by or affiliated with APCRDA, the Government of Andhra Pradesh or any other government body. Plot facts from our periodic copy of APCRDA's public LPS records are shown for convenience and may be out of date or incomplete. Confirm them with APCRDA.</p>

      <h2>Your account</h2>
      <ul>
        <li>Give accurate details and keep your password private. You are responsible for what happens under your account.</li>
        <li>You must be an adult able to enter a contract.</li>
      </ul>

      <h2>Listings</h2>
      <ul>
        <li>Post only plots you own or are authorised to sell, with accurate details, price and photos you have the right to use.</li>
        <li>"Verified" marks show only what our team says it checked. They are not a guarantee of title.</li>
        <li>We may review, edit, hide or remove any listing, and suspend accounts that break these terms, post false or misleading information, or misuse other people's contact details.</li>
      </ul>

      <h2>Don't</h2>
      <ul>
        <li>Collect other users' phone numbers or details in bulk, or use them for anything other than the enquiry they were given for.</li>
        <li>Post unlawful, fraudulent or offensive content, or try to disrupt or break into the service.</li>
      </ul>

      <h2>Limits</h2>
      <p>The service is provided as it is. To the extent the law allows, we are not liable for losses from dealings between users, or from errors in listings or third-party data (such as APCRDA's records). Nothing here limits rights you have under law that cannot be excluded.</p>

      <h2>Law and contact</h2>
      <p>These terms are governed by the laws of India. Write to us at <a href={`mailto:${SITE.email}`}>{SITE.email}</a> with questions. See our <Link to="/privacy">privacy policy</Link> for how we handle your information.</p>
    </Page>
  );
}

export function DeleteAccountInfo() {
  return (
    <Page title="Delete your account and data">
      <p>You can delete your {SITE.name} account and the data tied to it at any time.</p>

      <h2>In the app or on the site</h2>
      <ol>
        <li>Sign in, then open <b>My account</b>.</li>
        <li>Choose the <b>Profile</b> tab and scroll to <b>Delete account</b>.</li>
        <li>Enter your password and confirm. The deletion is immediate.</li>
      </ol>
      <p><Link className="btn sm" to="/account?tab=profile">Go to my account</Link></p>

      <h2>Can't sign in?</h2>
      <p>Email <a href={`mailto:${SITE.email}?subject=Delete%20my%20PropSara%20account`}>{SITE.email}</a> from the email address on the account, or tell us the mobile number you registered with. We will confirm it is you, and delete the account within 30 days.</p>

      <h2>What is deleted</h2>
      <ul>
        <li>Your profile, sign-in and notification settings.</li>
        <li>Your listings with their photos and price history.</li>
        <li>Enquiries you sent or received, and buyer requirements saved with your phone number or email.</li>
        <li>Your saved searches and alerts.</li>
      </ul>
      <h2>What may remain</h2>
      <p>Backups that expire on a short schedule, and anything we are legally required to keep. See the <Link to="/privacy">privacy policy</Link>.</p>
    </Page>
  );
}
