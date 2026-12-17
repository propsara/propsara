export type DocKey = "ec" | "saleDeed" | "passbook" | "layoutApproval" | "taxReceipt" | "adangal";
export interface FairPrice { basis: string; medianPerSqYd: number; diffPct: number; label: "below" | "near" | "above"; comps: number }
export interface PriceDrop { fromPerSqYd: number; toPerSqYd: number; pct: number; changedAt: string }
export type Status = "pending" | "approved" | "rejected";
export type Availability = "active" | "inactive" | "sold";

/** Shown to admins only. */
export interface Poster { accountType: AccountType; id: number; name: string; email: string; phone: string; emailVerified: boolean; phoneVerified: boolean; role: string; joinedAt: string; listings: number; liveListings: number }

export interface Plot {
  poster?: Poster | null;
  /** The dealer or owner to contact for this plot, or null to use the PropSara team. */
  contact?: { id: number; name: string; accountType: AccountType; phone: string; phoneVerified: boolean } | null;
  id: number;
  ownerId: number | null;
  plotCode: string;
  /** The owner keeps the plot number private. */
  hidePlotCode: boolean;
  /** Set by the API when the number was removed from this response (the viewer is not the owner or an admin). */
  plotCodeHidden?: boolean;
  title: string;
  village: string;
  type: "Residential" | "Commercial";
  facing: string;
  sizeSqYd: number;
  pricePerSqYd: number;
  totalPrice: number;
  landmark: string;
  lat: number | null;
  lng: number | null;
  description: string;
  status: Status;
  availability: Availability;
  soldAt: string | null;
  badge: string;
  createdAt: string;
  approvedAt: string | null;
  approvalAuthority: string;
  approvalNumber: string;
  docs: Partial<Record<DocKey, boolean>>;
  verifiedOwner: boolean;
  verifiedApproval: boolean;
  verifiedDocs: Partial<Record<DocKey, boolean>>;
  coverPhotoId: number | null;
  photoCount: number;
  views?: number;
  enquiryCount?: number;
  photoIds?: number[];
  fairPrice: FairPrice | null;
  priceDrop: PriceDrop | null;
  priceHistory?: { pricePerSqYd: number; sizeSqYd: number; totalPrice: number; at: string }[];
}

export interface PlotPage { items: Plot[]; total: number; page: number; limit: number }
export interface Meta { total: number; sellers?: number; avgPricePerSqYd: number; villages: { name: string; count: number; avgPricePerSqYd: number }[] }
export type AccountType = "dealer" | "owner";
export const ACCOUNT_LABEL: Record<AccountType, string> = { dealer: "Dealer", owner: "Owner" };
export interface User { id: number; name: string; email: string; role: "user" | "admin"; emailVerified: boolean; phone: string; phoneVerified: boolean; accountType: AccountType }
export type PlotInput = Pick<Plot, "approvalAuthority" | "approvalNumber" | "docs" | "title" | "plotCode" | "hidePlotCode" | "village" | "type" | "facing" | "sizeSqYd" | "pricePerSqYd" | "landmark" | "lat" | "lng" | "description">;

export const FACINGS = [
  "East", "West", "North", "South",
  "North-East", "North-West", "South-East", "South-West", "North-South", "East-West",
  "North-South-East", "North-South-West", "North-East-West", "South-East-West",
  "North-South-East-West",
];

export const inr = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : `₹${(n / 1e5).toFixed(1)} L`);

export const APPROVALS = ["", "CRDA", "DTCP", "RERA", "Gram Panchayat", "Other"];
export const DOC_LABELS: Record<DocKey, string> = {
  ec: "Encumbrance Certificate (EC)",
  saleDeed: "Sale / title deed",
  passbook: "Pattadar passbook / patta",
  layoutApproval: "Layout / authority approval copy",
  taxReceipt: "Property tax receipt",
  adangal: "Adangal / survey record (1-B)",
};
export const DOC_KEYS = Object.keys(DOC_LABELS) as DocKey[];


export interface ApcrdaPlot {
  plotCode: string; plotNo: number | null; category: string | null; village: string | null;
  township: number | null; sector: number | null; colony: number | null; block: number | null;
  allottedSqYd: number | null; lengthFt: number | null; widthFt: number | null;
  neighbours: { north: string | null; east: string | null; south: string | null; west: string | null };
  codeOld: string | null;
  roadSides: { direction: string; label: string; widthM: number | null }[];
  suggestedFacing: string | null;
  allocations: { name: string; kind: string | null; distanceM: number }[];
  hazards: { kind: "Burial ground" | "Water body"; name: string | null; distanceM: number }[];
  snapshots: { zoom: "near" | "medium" | "far"; label: string; path: string; width: number; height: number; polygonPx: [number, number][]; groundWidthM: number }[];
  boundary: [number, number][]; center: { lat: number; lng: number } | null; mapsLink: string | null; source: "APCRDA GIS";
}
/** fetchedAt is when PropSara's copy of APCRDA's layers was made. */
export interface ApcrdaResult { plot: ApcrdaPlot; fetchedAt: string; cached: boolean }
/** GET /api/apcrda/status. Off (and everything empty) when there is no copy of APCRDA's layers. */
export interface ApcrdaStatus {
  enabled: boolean;
  copiedAt: string | null;
  plots: number;
  /** Copy and drawing version for picture URLs (&v=), so a new copy or drawing is fetched again. */
  version: string | null;
  tiles: { url: string; minZoom: number; maxZoom: number; bounds: [[number, number], [number, number]] | null } | null;
  /** The zones present in the copy, with the LPS legend's labels and colours. */
  legend: { label: string; fill: string | null; outline: string | null; hatch: "backward" | "forward" | "horizontal" | "vertical" | "cross" | "diagonal-cross" | null }[];
}

/** "919876543210" -> "+91 98765 43210" */
export const fmtPhone = (p: string) => (p.length === 12 && p.startsWith("91") ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : p ? `+${p}` : "");
