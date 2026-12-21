// Set VITE_WHATSAPP (country code + number, no "+") and VITE_PHONE in web/.env.local
export const SITE = {
  name: "PropSara",
  /** Who people contact. Override with VITE_WHATSAPP, VITE_PHONE and VITE_EMAIL if this changes. */
  seller: "PropSara",
  whatsapp: import.meta.env.VITE_WHATSAPP ?? "919989889337",
  phone: import.meta.env.VITE_PHONE ?? "+919989889337",
  email: import.meta.env.VITE_EMAIL ?? "info@propsara.com",
};
export const waLink = (text: string) => `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(text)}`;

/** APCRDA's own LPS app ("GIS @ Amaravati"), the source of the plot records PropSara copies. */
export const APCRDA_LPS_APP = "https://gis.apcrda.org/APCRDA/apps/lps/";
/** Opens APCRDA's LPS app centred on a point. widget_6 is its map; Experience Builder takes the centre and scale after the #. */
export const apcrdaViewerLink = (lat: number, lng: number) =>
  `${APCRDA_LPS_APP}#widget_6=center:${lng.toFixed(6)}%2C${lat.toFixed(6)}%2C4326,scale:2000`;

/**
 * Official government sites a buyer can check a plot against. The site only links to them: it never
 * copies or hosts their documents, so nothing personal is stored here. Each address can be overridden
 * with the env var named beside it, in case a department moves its site.
 */
export const OFFICIAL_LINKS = {
  apcrda: import.meta.env.VITE_LINK_APCRDA ?? "https://crda.ap.gov.in",
  rera: import.meta.env.VITE_LINK_RERA ?? "https://rera.ap.gov.in",
  landRecords: import.meta.env.VITE_LINK_LAND_RECORDS ?? "https://meebhoomi.ap.gov.in",
  registration: import.meta.env.VITE_LINK_REGISTRATION ?? "https://registration.ap.gov.in",
};
