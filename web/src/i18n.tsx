import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Lang = "en" | "te";

/** Telugu text, keyed by the English wording used in the page. Anything missing simply stays in English. */
const TE: Record<string, string> = {
  // Menu and footer
  "Search": "వెతకండి", "Tools": "సాధనాలు", "Contact": "సంప్రదించండి", "My account": "నా ఖాతా", "Sign out": "సైన్ అవుట్",
  "Sign in / Sign up": "సైన్ ఇన్ / సైన్ అప్", "Post Property": "ప్రాపర్టీ పోస్ట్ చేయండి", "Post property": "ప్రాపర్టీ పోస్ట్ చేయండి",
  "+ Post property": "+ ప్రాపర్టీ పోస్ట్ చేయండి", "Menu": "మెను", "Account": "ఖాతా", "Explore": "అన్వేషించండి", "Search plots": "ప్లాట్లు వెతకండి",
  "Plot code lookup": "ప్లాట్ కోడ్ శోధన", "Buyer requirement": "కొనుగోలుదారు అవసరం", "Search alerts": "శోధన అలర్ట్‌లు",
  "Buyer tools": "కొనుగోలుదారు సాధనాలు", "Sign in": "సైన్ ఇన్", "WhatsApp us": "వాట్సాప్‌లో సంప్రదించండి", "Send a message": "సందేశం పంపండి",
  "WhatsApp": "వాట్సాప్", "Back home": "హోమ్‌కు వెళ్లండి", "Page not found": "పేజీ కనబడలేదు", "Fix it now": "ఇప్పుడే సరిచేయండి", "Loading…": "లోడ్ అవుతోంది…",
  "Admin": "అడ్మిన్",
  // Home
  "Amaravati · APCRDA LPS plots": "అమరావతి · APCRDA LPS ప్లాట్లు", "Village": "గ్రామం", "Budget": "బడ్జెట్", "All Amaravati villages": "అమరావతి గ్రామాలన్నీ",
  "Any budget": "ఏ బడ్జెట్ అయినా", "Search LPS plots": "LPS ప్లాట్లు వెతకండి", "Active listings": "యాక్టివ్ లిస్టింగ్‌లు", "Avg per sq.yd": "చ.గ.కు సగటు",
  "Villages": "గ్రామాలు", "Fresh on the market": "కొత్తగా మార్కెట్లోకి", "Latest LPS plots in Amaravati": "అమరావతిలో తాజా LPS ప్లాట్లు",
  "Browse all →": "అన్నీ చూడండి →", "Capital region": "రాజధాని ప్రాంతం", "Explore by village": "గ్రామాల వారీగా చూడండి",
  "New to LPS plots?": "LPS ప్లాట్లకు కొత్తా?", "What is an LPS plot?": "LPS ప్లాట్ అంటే ఏమిటి?", "Before you buy": "కొనే ముందు",
  "1. Check the plot code and approval": "1. ప్లాట్ కోడ్, అనుమతిని తనిఖీ చేయండి",
  "Match them with the allotment and layout records.": "వాటిని కేటాయింపు, లేఅవుట్ రికార్డులతో సరిపోల్చండి.",
  "2. Ask for the documents": "2. పత్రాలు అడగండి", "EC, title deed, passbook, approval copy and tax receipts.": "EC, టైటిల్ డీడ్, పాస్‌బుక్, అనుమతి కాపీ, పన్ను రసీదులు.",
  "3. Budget the full cost": "3. మొత్తం ఖర్చును లెక్కించండి", "Add stamp duty and registration, and plan your EMI.": "స్టాంప్ డ్యూటీ, రిజిస్ట్రేషన్ కలిపి, మీ EMI ప్లాన్ చేసుకోండి.",
  "Tools that save you time": "సమయం ఆదా చేసే సాధనాలు", "Search on the map": "మ్యాప్‌లో వెతకండి",
  "Filter plots and the list follows as you move around the map.": "ప్లాట్లను ఫిల్టర్ చేయండి; మ్యాప్‌ను కదిలిస్తే జాబితా మారుతుంది.",
  "Enter a plot code to see its location, area price context and nearby plots.": "ప్లాట్ కోడ్ ఇస్తే దాని లొకేషన్, ప్రాంతపు ధరలు, సమీప ప్లాట్లు చూడవచ్చు.",
  "Stamp duty estimate": "స్టాంప్ డ్యూటీ అంచనా", "Convert gajam, cents and acres, and estimate stamp duty and EMI.": "గజాలు, సెంట్లు, ఎకరాలను మార్చండి; స్టాంప్ డ్యూటీ, EMI అంచనా వేయండి.",
  "Sell your plot": "మీ ప్లాట్ అమ్మండి", "Post your property and reach buyers directly. Listings go live after a quick review.": "మీ ప్రాపర్టీని పోస్ట్ చేసి కొనుగోలుదారులను నేరుగా చేరుకోండి. త్వరిత సమీక్ష తర్వాత లిస్టింగ్ లైవ్ అవుతుంది.",
  "Can't find the right plot? Tell us what you need and we'll match it.": "సరైన ప్లాట్ దొరకలేదా? మీకు ఏం కావాలో చెప్పండి, మేము సరిపోల్చి చూపిస్తాం.", "Buy smarter": "తెలివిగా కొనండి",
  "Under ₹25L": "₹25L లోపు", "Under ₹50L": "₹50L లోపు", "Under ₹1 Cr": "₹1 కోట్ లోపు",
  // Search
  "Get alerts for this search": "ఈ శోధనకు అలర్ట్‌లు పొందండి", "Any": "ఏదైనా", "Cancel": "రద్దు", "Clear all": "అన్నీ క్లియర్ చేయండి", "Clear filters": "ఫిల్టర్లు క్లియర్ చేయండి", "plot": "ప్లాట్", "plots": "ప్లాట్లు", "Commercial": "వాణిజ్య",
  "Residential": "నివాస", "Done": "పూర్తి", "Facing": "దిశ", "Location": "ప్రాంతం", "Manage alerts": "అలర్ట్‌లను నిర్వహించండి", "Max price": "గరిష్ట ధర",
  "Max size (sq.yd)": "గరిష్ట విస్తీర్ణం (చ.గ.)", "Min size (sq.yd)": "కనిష్ట విస్తీర్ణం (చ.గ.)", "Name": "పేరు", "Newest": "కొత్తవి",
  "Price: high to low": "ధర: ఎక్కువ నుండి తక్కువ",
  "Price: low to high": "ధర: తక్కువ నుండి ఎక్కువ", "Sort": "క్రమం", "Type": "రకం", "WhatsApp number": "వాట్సాప్ నంబర్",
  "Filters": "ఫిల్టర్లు", "Expand map": "మ్యాప్ పెద్దది చేయండి", "Show list": "జాబితా చూపించండి", "List": "జాబితా", "Map": "మ్యాప్",
  "Selected plot": "ఎంచుకున్న ప్లాట్", "View plot": "ప్లాట్ చూడండి", "Close": "మూసివేయండి",
  "Call the seller": "అమ్మకందారుకు కాల్ చేయండి", "WhatsApp the seller": "అమ్మకందారుకు వాట్సాప్ చేయండి",
  "No plots in this part of the map.": "మ్యాప్‌లోని ఈ భాగంలో ప్లాట్లు లేవు.", "Show all matching plots": "సరిపోలే అన్ని ప్లాట్లు చూపించండి",
  "Show all plots": "అన్ని ప్లాట్లు చూపించండి", "No plots are listed yet.": "ఇంకా ఏ ప్లాట్లూ లిస్ట్ కాలేదు.",
  // Plot card and page
  "Call": "కాల్", "Compare": "పోల్చండి", "Send Enquiry": "విచారణ పంపండి", "View Details": "వివరాలు చూడండి", "✔ Verified": "✔ ధృవీకరించబడింది", "sq.yd": "చ.గ.",
  "Back": "వెనుకకు", "Chat on WhatsApp": "వాట్సాప్‌లో చాట్ చేయండి", "Owner verified": "యజమాని ధృవీకరణ", "APCRDA record": "APCRDA రికార్డు",
  "About this plot": "ఈ ప్లాట్ గురించి", "Area": "విస్తీర్ణం", "Convert units": "యూనిట్లు మార్చండి", "Loan EMI": "లోన్ EMI",
  "Map pin is indicative. Contact us for the exact boundary.": "మ్యాప్ పిన్ సుమారు సూచన మాత్రమే. ఖచ్చితమైన హద్దుల కోసం మమ్మల్ని సంప్రదించండి.",
  "Message": "సందేశం", "Nearby plots": "సమీప ప్లాట్లు", "Nearby places": "సమీప ప్రదేశాలు", "Open in APCRDA interactive map": "APCRDA ఇంటరాక్టివ్ మ్యాప్‌లో తెరవండి",
  "Overview": "సారాంశం", "Plot code": "ప్లాట్ కోడ్", "Plot details": "ప్లాట్ వివరాలు", "Posted": "పోస్ట్ చేసిన తేదీ", "Price": "ధర", "Price per sq.yd": "చ.గ. ధర",
  "See similar plots": "ఇలాంటి ప్లాట్లు చూడండి", "Send an enquiry": "విచారణ పంపండి", "Send enquiry": "విచారణ పంపండి", "Sign in to view number": "నంబర్ చూడటానికి సైన్ ఇన్ చేయండి",
  "We hide numbers from signed-out visitors to protect sellers from spam.": "అమ్మకందారులను స్పామ్ నుండి కాపాడటానికి సైన్ అవుట్ అయినవారికి నంబర్లు చూపించము.",
  "This plot has been sold.": "ఈ ప్లాట్ అమ్ముడైంది.", "Total value": "మొత్తం విలువ", "✔ Verified phone": "✔ ధృవీకరించిన ఫోన్",
  "Full APCRDA details": "పూర్తి APCRDA వివరాలు", "Official plan view": "అధికారిక ప్లాన్ వ్యూ",
  "Phone / WhatsApp": "ఫోన్ / వాట్సాప్", "I agree to be contacted by phone, WhatsApp or email about this enquiry.": "ఈ విచారణ గురించి ఫోన్, వాట్సాప్ లేదా ఇమెయిల్ ద్వారా నన్ను సంప్రదించడానికి అంగీకరిస్తున్నాను.",
  "Previous": "మునుపటి", "Next": "తదుపరి", "No plots match your filters.": "మీ ఫిల్టర్లకు సరిపోలే ప్లాట్లు లేవు.",
  // Account
  "Account type": "ఖాతా రకం", "Mobile number": "మొబైల్ నంబర్", "Email": "ఇమెయిల్", "Email not verified": "ఇమెయిల్ ధృవీకరించలేదు", "In review": "సమీక్షలో",
  "Inactive": "నిష్క్రియ", "Sold": "అమ్ముడైనవి", "Live": "లైవ్", "Rejected": "తిరస్కరించబడింది", "Live listings": "లైవ్ లిస్టింగ్‌లు", "Verify mobile": "మొబైల్ ధృవీకరించండి",
  "Verify mobile to post": "పోస్ట్ చేయడానికి మొబైల్ ధృవీకరించండి", "Verify now": "ఇప్పుడే ధృవీకరించండి", "Not verified": "ధృవీకరించలేదు",
  "✔ Mobile verified": "✔ మొబైల్ ధృవీకరించబడింది", "✔ Email verified": "✔ ఇమెయిల్ ధృవీకరించబడింది", "✔ Verified on WhatsApp": "✔ వాట్సాప్‌లో ధృవీకరించబడింది",
  "Waiting for your message…": "మీ సందేశం కోసం వేచి ఉన్నాం…", "Add mobile": "మొబైల్ జోడించండి", "Change": "మార్చండి",
  "Your sign-in, and how buyers reach you. To change it, contact us.": "మీ సైన్-ఇన్, కొనుగోలుదారులు మిమ్మల్ని చేరే నంబర్. మార్చాలంటే మమ్మల్ని సంప్రదించండి.",
  "Everyone starts as a dealer. Switch to owner if you are selling your own plot.": "అందరూ డీలర్‌గా మొదలవుతారు. మీ సొంత ప్లాట్ అమ్ముతుంటే ఓనర్‌గా మార్చండి.",
  "Listings": "లిస్టింగ్‌లు", "Enquiries": "విచారణలు", "Profile": "ప్రొఫైల్", "Delete": "తొలగించండి", "Edit": "సవరించండి", "Mark as sold": "అమ్ముడైనట్లు గుర్తించండి",
  "Relist": "మళ్లీ లిస్ట్ చేయండి", "View": "చూడండి", "Save note": "నోట్ సేవ్ చేయండి", "No enquiries found": "విచారణలు కనబడలేదు", "No listings found": "లిస్టింగ్‌లు కనబడలేదు",
};

interface Ctx { lang: Lang; setLang(l: Lang): void; t(s: string): string }
const LangCtx = createContext<Ctx>({ lang: "en", setLang: () => {}, t: (s) => s });
export const useT = () => useContext(LangCtx);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => { try { return localStorage.getItem("lang") === "te" ? "te" : "en"; } catch { return "en"; } });
  const setLang = (l: Lang) => { setLangState(l); try { localStorage.setItem("lang", l); } catch { /* private mode */ } };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => ({ lang, setLang, t: (s) => (lang === "te" ? TE[s] ?? s : s) }), [lang]);
  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}

/** Translates plain text: <T>Search</T>. Text without a Telugu entry shows in English. */
export function T({ children }: { children: string }) { return <>{useT().t(children)}</>; }
