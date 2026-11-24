import { z } from "zod";

/** Digits only, with country code. A bare 10-digit number is assumed to be Indian (+91). */
export function normalizePhone(s: string): string | null {
  const d = s.replace(/\D/g, "");
  const n = d.length === 10 ? "91" + d : d.length === 11 && d.startsWith("0") ? "91" + d.slice(1) : d;
  return /^\d{11,15}$/.test(n) ? n : null;
}

/** Zod field that accepts what people type ("98765 43210", "+91 98765-43210") and stores the clean form. */
export const phoneField = z.string().transform((s, ctx) => {
  const n = normalizePhone(s);
  if (!n) { ctx.addIssue({ code: "custom", message: "Enter a valid mobile number" }); return z.NEVER; }
  return n;
});
