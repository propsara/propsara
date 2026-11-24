import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth";
import Logo from "./components/Logo";
import { SITE, waLink } from "./config";
import Home from "./pages/Home";
import Search from "./pages/Search";
import PlotDetail from "./pages/PlotDetail";
import Location from "./pages/Location";
import PlotCode from "./pages/PlotCode";
import Contact from "./pages/Contact";
import { Login, Register } from "./pages/AuthPages";
import Saved from "./pages/Saved";
import Account from "./pages/Account";
import Compare from "./pages/Compare";
import { CompareTray } from "./compare";
import VerifyEmail from "./pages/VerifyEmail";
import Tools from "./pages/Tools";
import { PostProperty, EditProperty } from "./pages/PostProperty";
import MyListings from "./pages/MyListings";
import Admin from "./pages/Admin";
import Icon from "./components/Icon";

function Guard({ admin, children }: { admin?: boolean; children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <div className="wrap" style={{ padding: 40 }}>Loading…</div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (admin && user.role !== "admin") return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** A gentle reminder while the email or phone is not yet confirmed. */
function AccountBanner() {
  const { user } = useAuth();
  const loc = useLocation();
  if (!user || user.role === "admin" || loc.pathname === "/account" || loc.pathname === "/verify-email") return null;
  const msg = !user.phone ? "Add your mobile number so buyers and our team can reach you."
    : !user.phoneVerified ? "Verify your mobile number on WhatsApp to start posting and saving searches." : "";
  if (!msg) return null;
  return <div className="banner" role="status"><div className="wrap">{msg} <Link to="/account"><b>Fix it now</b></Link></div></div>;
}

function Layout() {
  const { user, logout, favs } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo({ top: 0, left: 0, behavior: "instant" }); }, [loc.pathname]);
  return (
    <>
      <header className="site"><div className="wrap bar">
        <Link to="/" aria-label="SaraProps home"><Logo /></Link>
        <button className="btn alt sm menu-btn" onClick={() => setOpen(!open)} aria-expanded={open}>Menu</button>
        <nav className={"main" + (open ? " open" : "")}>
          <NavLink to="/search">Search</NavLink>
          <NavLink to="/plot-code">Plot Code</NavLink>
          <NavLink to="/tools">Tools</NavLink>
          <NavLink to="/contact">Contact</NavLink>
          {user && <NavLink to="/saved">Saved ({favs.size})</NavLink>}
          {user && <NavLink to="/account">Account</NavLink>}
          {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
          {user ? (<><NavLink to="/my-listings">My listings</NavLink><button className="link" onClick={logout}>Sign out</button></>)
            : (<Link className="btn alt sm" to="/login">Sign in / Sign up</Link>)}
          <Link className="btn sm" to="/post">Post Property</Link>
        </nav>
      </div></header>
      <AccountBanner />
      <main><Outlet /></main>
      <CompareTray />
      <footer className="site"><div className="wrap">
        <div className="cols">
          <div>
            <Logo light />
            <p style={{ maxWidth: 320 }}>APCRDA LPS residential and commercial plots in Amaravati, searchable by village, price, facing and size. Talk to us directly on call or WhatsApp.</p>
          </div>
          <div><h4>Explore</h4><ul>
            <li><Link to="/search">Search plots</Link></li>
            <li><Link to="/plot-code">Plot code lookup</Link></li><li><Link to="/contact?topic=plot">Buyer requirement</Link></li></ul></div>
          <div><h4>Account</h4><ul>
            <li><Link to="/post">Post property</Link></li><li><Link to="/my-listings">My listings</Link></li>
            <li><Link to="/saved">Saved plots &amp; alerts</Link></li><li><Link to="/tools">Buyer tools</Link></li><li><Link to="/login">Sign in</Link></li></ul></div>
          <div><h4>Contact</h4><ul>
            <li>{SITE.seller}</li>
            <li><a href={`tel:${SITE.phone}`}>{SITE.phone}</a></li>
            <li><a href={`mailto:${SITE.email}`}>{SITE.email}</a></li>
            <li><a href={waLink("Hi SaraProps")} target="_blank" rel="noopener noreferrer">WhatsApp us</a></li>
            <li><Link to="/contact">Send a message</Link></li></ul></div>
        </div>
        <div className="fine">© {new Date().getFullYear()} {SITE.name}. Listings are indicative; verify documents before purchase.</div>
      </div></footer>
      <a className="wafab" href={waLink("Hi SaraProps, I'm interested in plots.")} target="_blank" rel="noopener noreferrer"><Icon name="whatsapp" size={20} /> WhatsApp</a>
    </>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="buy" element={<Navigate to="/search" replace />} /> {/* old links */}
        <Route path="plots/:id" element={<PlotDetail />} />
        <Route path="locations/:village" element={<Location />} />
        <Route path="map" element={<Navigate to="/search" replace />} />
        <Route path="plot-code" element={<PlotCode />} />
        <Route path="requirement" element={<Navigate to="/contact?topic=plot" replace />} />
        <Route path="contact" element={<Contact />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="saved" element={<Guard><Saved /></Guard>} />
        <Route path="favorites" element={<Navigate to="/saved" replace />} />
        <Route path="tools" element={<Tools />} />
        <Route path="compare" element={<Compare />} />
        <Route path="account" element={<Guard><Account /></Guard>} />
        <Route path="verify-email" element={<VerifyEmail />} />
        <Route path="post" element={<Guard><PostProperty /></Guard>} />
        <Route path="my-listings" element={<Guard><MyListings /></Guard>} />
        <Route path="my-listings/:id/edit" element={<Guard><EditProperty /></Guard>} />
        <Route path="admin" element={<Guard admin><Admin /></Guard>} />
        <Route path="*" element={<div className="wrap narrow" style={{ padding: "64px 20px" }}><h1>Page not found</h1><p><Link className="btn" to="/">Back home</Link></p></div>} />
      </Route>
    </Routes>
  );
}
