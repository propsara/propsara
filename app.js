(async function () {
  const $ = (id) => document.getElementById(id);
  const cfg = window.SARA;
  const inr = (n) => n >= 1e7 ? "₹" + (n / 1e7).toFixed(2) + " Cr" : "₹" + (n / 1e5).toFixed(1) + " L";
  const wa = (text) => "https://wa.me/" + cfg.whatsapp + "?text=" + encodeURIComponent(text);

  let plots = [];
  try { plots = await (await fetch("data/plots.json")).json(); }
  catch (e) { $("list").textContent = "Could not load listings. Serve the folder over http (see README)."; return; }
  plots.forEach((p) => (p.total = p.sizeSqYd * p.pricePerSqYd));

  let favs = [];
  try { favs = JSON.parse(localStorage.getItem("sp_favs") || "[]"); } catch (e) {}
  const saveFavs = () => { try { localStorage.setItem("sp_favs", JSON.stringify(favs)); } catch (e) {} };

  const villages = [...new Set(plots.map((p) => p.village))].sort();
  villages.forEach((v) => $("fVillage").add(new Option(v, v)));

  $("sTotal").textContent = plots.length;
  $("sVill").textContent = villages.length;
  $("sAvg").textContent = "₹" + Math.round(plots.reduce((s, p) => s + p.pricePerSqYd, 0) / plots.length).toLocaleString("en-IN");
  $("yr").textContent = new Date().getFullYear();
  $("fab").href = wa("Hi SaraProps, I'm interested in plots.");

  const map = L.map("map").setView([plots[0].lat, plots[0].lng], 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors" }).addTo(map);
  const layer = L.layerGroup().addTo(map);

  function filtered() {
    const t = $("fType").value, v = $("fVillage").value, f = $("fFacing").value;
    const s = +$("fSize").value, mp = +$("fPrice").value, sort = $("fSort").value;
    const r = plots.filter((p) => (!t || p.type === t) && (!v || p.village === v) && (!f || p.facing === f) &&
      p.sizeSqYd >= s && (!mp || p.total <= mp));
    r.sort((a, b) => sort === "lo" ? a.total - b.total : sort === "hi" ? b.total - a.total : b.posted.localeCompare(a.posted));
    return r;
  }

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function render() {
    const r = filtered();
    $("count").textContent = r.length + " plot" + (r.length === 1 ? "" : "s");
    $("favCount").textContent = "Favorites: " + favs.length;
    $("empty").hidden = r.length > 0;
    const list = $("list"); list.replaceChildren();
    layer.clearLayers();
    r.forEach((p) => {
      const card = el("div", "card");
      const th = el("div", "thumb");
      th.append(el("span", "badge", p.badge));
      const fav = el("button", "fav", favs.includes(p.id) ? "♥" : "♡");
      fav.setAttribute("aria-label", "Toggle favorite");
      fav.onclick = () => { favs = favs.includes(p.id) ? favs.filter((x) => x !== p.id) : [...favs, p.id]; saveFavs(); render(); };
      th.append(fav);
      const body = el("div", "body");
      body.append(el("div", "price", inr(p.total)));
      body.append(el("div", "muted", "₹" + p.pricePerSqYd.toLocaleString("en-IN") + " / sq.yd · " + p.sizeSqYd + " sq.yd"));
      body.append(el("div", null, p.title));
      const tags = el("div", "tags");
      [p.type, p.facing + " facing", p.village, p.landmark].forEach((x) => tags.append(el("span", null, x)));
      body.append(tags);
      const act = el("div", "actions");
      const call = el("a", "btn alt", "Call"); call.href = "tel:" + cfg.phone;
      const w = el("a", "btn wa", "WhatsApp"); w.target = "_blank"; w.rel = "noopener";
      w.href = wa("Hi SaraProps, I'm interested in plot #" + p.id + " (" + p.title + ", " + p.village + ").");
      act.append(call, w); body.append(act);
      card.append(th, body); list.append(card);
      L.marker([p.lat, p.lng]).addTo(layer).bindPopup(inr(p.total) + " · " + p.sizeSqYd + " sq.yd<br>" + p.village);
    });
    if (r.length) map.fitBounds(r.map((p) => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 14 });
  }

  ["fType", "fVillage", "fFacing", "fSize", "fPrice", "fSort"].forEach((id) => $(id).addEventListener("change", render));
  $("clear").onclick = () => { ["fType", "fVillage", "fFacing"].forEach((id) => ($(id).value = "")); $("fSize").value = "0"; $("fPrice").value = "0"; $("fSort").value = "new"; render(); };

  $("lead").addEventListener("submit", (e) => {
    e.preventDefault();
    window.open(wa("Name: " + $("lName").value + "\nPhone: " + $("lPhone").value + "\n" + $("lMsg").value), "_blank", "noopener");
  });

  render();
})();
