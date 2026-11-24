export type Status = "pending" | "approved" | "rejected";

export interface Plot {
  id: number;
  ownerId: number | null;
  plotCode: string;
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
  badge: string;
  createdAt: string;
}

export interface PlotPage { items: Plot[]; total: number; page: number; limit: number }
export interface Meta { total: number; avgPricePerSqYd: number; villages: { name: string; count: number; avgPricePerSqYd: number }[] }
export interface User { id: number; name: string; email: string; role: "user" | "admin" }
export type PlotInput = Pick<Plot, "title" | "plotCode" | "village" | "type" | "facing" | "sizeSqYd" | "pricePerSqYd" | "landmark" | "lat" | "lng" | "description">;

export const FACINGS = ["East", "West", "North", "South", "North-East", "North-West", "South-East", "South-West"];

export const inr = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : `₹${(n / 1e5).toFixed(1)} L`);
