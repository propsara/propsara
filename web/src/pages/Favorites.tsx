import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { useGet } from "../api";
import { Loading } from "../components/bits";
import PlotCard from "../components/PlotCard";
import type { Plot } from "../types";

export default function Favorites() {
  const { favs } = useAuth();
  const { data, error, reload } = useGet<Plot[]>("/favorites");
  // Refresh the list when a favorite is toggled from a card.
  useEffect(() => { reload(); }, [favs.size, reload]);
  return (
    <section><div className="wrap">
      <h1>Your favorites</h1>
      {!data ? <Loading error={error} /> : data.length === 0
        ? <p className="muted">No favorites yet. <Link to="/buy">Browse plots</Link></p>
        : <div className="grid">{data.map((p) => <PlotCard key={p.id} plot={p} />)}</div>}
    </div></section>
  );
}
