// Set VITE_WHATSAPP (country code + number, no "+") and VITE_PHONE in web/.env.local
export const SITE = {
  name: "SaraProps",
  /** Who people contact. Override with VITE_WHATSAPP, VITE_PHONE and VITE_EMAIL if this changes. */
  seller: "Saravest Properties",
  whatsapp: import.meta.env.VITE_WHATSAPP ?? "918247079331",
  phone: import.meta.env.VITE_PHONE ?? "+918247079331",
  email: import.meta.env.VITE_EMAIL ?? "sales@saravest.in",
};
export const waLink = (text: string) => `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(text)}`;

/** Opens APCRDA's own interactive LPS map centred on a point (their viewer decides how to use the parameters). */
export const apcrdaViewerLink = (lat: number, lng: number) =>
  `https://gis.apcrda.org/lps/index.html?center=${lng.toFixed(6)},${lat.toFixed(6)}&level=19`;
