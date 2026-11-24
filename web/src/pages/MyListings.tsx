import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errorText, useGet } from "../api";
import { Loading } from "../components/bits";
import { inr, type Plot } from "../types";

export default function MyListings() {
  const { data, error, reload } = useGet<Plot[]>("/my/plots");
  const [err, setErr] = useState("");

  async function remove(p: Plot) {
    if (!confirm(`Delete "${p.title}"?`)) return;
    try { await api("DELETE", `/plots/${p.id}`); reload(); } catch (x) { setErr(errorText(x)); }
  }

  return (
    <section><div className="wrap">
      <div className="meta"><h1>My listings</h1><Link className="btn" to="/post">Post property</Link></div>
      {err && <div className="alert">{err}</div>}
      {!data ? <Loading error={error} /> : data.length === 0 ? <p className="muted">You haven't posted anything yet.</p> : (
        <table>
          <thead><tr><th>Title</th><th>Village</th><th>Price</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map((p) => (
            <tr key={p.id}>
              <td><Link to={`/plots/${p.id}`}>{p.title}</Link></td><td>{p.village}</td><td>{inr(p.totalPrice)}</td>
              <td><span className={`pill ${p.status}`}>{p.status}</span></td>
              <td style={{ whiteSpace: "nowrap" }}>
                <Link className="btn alt sm" to={`/my-listings/${p.id}/edit`}>Edit</Link>{" "}
                <button className="btn danger sm" onClick={() => remove(p)}>Delete</button></td>
            </tr>))}</tbody>
        </table>
      )}
    </div></section>
  );
}
