// Set VITE_WHATSAPP (country code + number, no "+") and VITE_PHONE in web/.env.local
export const SITE = {
  name: "SaraProps",
  whatsapp: import.meta.env.VITE_WHATSAPP ?? "910000000000",
  phone: import.meta.env.VITE_PHONE ?? "+910000000000",
};
export const waLink = (text: string) => `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(text)}`;
