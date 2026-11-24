import type { Config } from "./config.js";

export interface Mail { to: string; subject: string; text: string; html: string }
export interface Mailer { readonly name: string; send(mail: Mail): Promise<void> }

const TIMEOUT_MS = 10000;

/** Sends through Resend's HTTP API. */
function resendMailer(apiKey: string, from: string): Mailer {
  return {
    name: "resend",
    async send(m) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Resend answered ${res.status}`);
    },
  };
}

/** Sends through any SMTP server (for example Gmail with an app password). */
function smtpMailer(url: string, from: string): Mailer {
  return {
    name: "smtp",
    async send(m) {
      const nodemailer = await import("nodemailer"); // loaded only when SMTP is used
      const transport = nodemailer.createTransport({ url, connectionTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS });
      await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text, html: m.html });
    },
  };
}

/** Development helper: prints the email so the link can be clicked from the log. */
const consoleMailer: Mailer = {
  name: "console",
  async send(m) { console.log(`\n[mail] To: ${m.to}\n[mail] Subject: ${m.subject}\n${m.text}\n`); },
};

const unconfigured: Mailer = {
  name: "none",
  async send() { throw new Error("Email is not configured (set RESEND_API_KEY or SMTP_URL, and MAIL_FROM)"); },
};

export function createMailer(cfg: Config): Mailer {
  if (cfg.resendApiKey && cfg.mailFrom) return resendMailer(cfg.resendApiKey, cfg.mailFrom);
  if (cfg.smtpUrl && cfg.mailFrom) return smtpMailer(cfg.smtpUrl, cfg.mailFrom);
  return cfg.production ? unconfigured : consoleMailer;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function verificationMail(name: string, link: string): Omit<Mail, "to"> {
  return {
    subject: "Verify your email for SaraProps",
    text: `Hi ${name},\n\nConfirm your email address to start posting plots and saving searches on SaraProps:\n\n${link}\n\nThis link works for 24 hours. If you did not create an account, you can ignore this message.\n\nSaraProps`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#0c1c26">
      <h2 style="color:#16367f">Confirm your email</h2>
      <p>Hi ${esc(name)},</p>
      <p>Confirm your email address to start posting plots and saving searches on SaraProps.</p>
      <p><a href="${esc(link)}" style="display:inline-block;background:#d4a937;color:#1a1405;padding:12px 20px;border-radius:10px;font-weight:700;text-decoration:none">Verify my email</a></p>
      <p style="color:#58697a;font-size:14px">Or paste this link into your browser:<br>${esc(link)}</p>
      <p style="color:#58697a;font-size:14px">This link works for 24 hours. If you did not create an account, you can ignore this message.</p></div>`,
  };
}

/** Email to the sales team when a visitor asks about a plot or posts a requirement. */
export function leadMail(kind: "enquiry" | "requirement", f: { name: string; phone: string; email?: string; plot?: string; text?: string; budget?: number | null; forSeller?: boolean }): Omit<Mail, "to"> {
  const rows: [string, string][] = [
    ["Name", f.name], ["Phone", f.phone], ...(f.email ? [["Email", f.email] as [string, string]] : []),
    ...(f.plot ? [["Plot", f.plot] as [string, string]] : []),
    ...(f.budget ? [["Budget", `₹${f.budget.toLocaleString("en-IN")}`] as [string, string]] : []),
    ...(f.text ? [["Message", f.text] as [string, string]] : []),
  ];
  const title = kind === "enquiry" ? (f.forSeller ? "New enquiry on your plot" : "New plot enquiry") : "New buyer requirement";
  return {
    subject: `${title}: ${f.name}${f.plot ? ` (${f.plot})` : ""}`,
    text: `${title} on SaraProps\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nCall or WhatsApp them soon.`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:520px;color:#0c1c26"><h2 style="color:#16367f">${title}</h2>
      <table cellpadding="6" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#58697a;vertical-align:top">${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join("")}</table>
      <p style="color:#58697a;font-size:14px">Call or WhatsApp them soon.</p></div>`,
  };
}
