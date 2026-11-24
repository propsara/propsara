// Set VITE_WHATSAPP (country code + number, no "+") and VITE_PHONE in web/.env.local
export const SITE = {
  name: "SaraProps",
  whatsapp: import.meta.env.VITE_WHATSAPP ?? "910000000000",
  phone: import.meta.env.VITE_PHONE ?? "+910000000000",
};
export const waLink = (text: string) => `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(text)}`;

/** Opens APCRDA's own interactive LPS map centred on a point (their viewer decides how to use the parameters). */
export const apcrdaViewerLink = (lat: number, lng: number) =>
  `https://gis.apcrda.org/lps/index.html?center=${lng.toFixed(6)},${lat.toFixed(6)}&level=19`;
