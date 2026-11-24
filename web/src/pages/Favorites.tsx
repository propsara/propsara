import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import PlotCard from "../components/PlotCard";
import type { Plot } from "../types";

export function FavoritesList() {
  const { favs } = useAuth();
  const { data, error, reload } = useGet<Plot[]>("/favorites");
  // Refresh the list when a favorite is toggled from a card.
  useEffect(() => { reload(); }, [favs.size, reload]);
  if (!data) return <Loading error={error} />;
  return data.length === 0
    ? <p className="muted">No favorite plots yet. <Link to="/search">Browse plots</Link></p>
    : <div className="grid">{data.map((p) => <PlotCard key={p.id} plot={p} />)}</div>;
}
