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
import SellerProfile from "./pages/SellerProfile";
import Account from "./pages/Account";
import Compare from "./pages/Compare";
import { CompareTray } from "./compare";
import VerifyEmail from "./pages/VerifyEmail";
import Tools from "./pages/Tools";
import { PostProperty, EditProperty } from "./pages/PostProperty";
import Admin from "./pages/Admin";
import { DeleteAccountInfo, Privacy, Terms } from "./pages/Legal";
import Icon, { type IconName } from "./components/Icon";
import { T, useT } from "./i18n";

function Guard({ admin, children }: { admin?: boolean; children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <div className="wrap" style={{ padding: 40 }}><T>Loading…</T></div>;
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
  return <div className="banner" role="status"><div className="wrap">{msg} <Link to="/account"><b><T>Fix it now</T></b></Link></div></div>;
}

/** True when the site runs as an installed app (the Android app or an installed web app), not in a browser tab. */
function useAppMode() {
  useEffect(() => {
    const q = window.matchMedia("(display-mode: standalone)");
    const apply = () => {
      const app = q.matches || (navigator as { standalone?: boolean }).standalone === true || document.referrer.startsWith("android-app://");
      document.documentElement.classList.toggle("app-mode", app);
    };
    apply();
    q.addEventListener("change", apply);
    return () => q.removeEventListener("change", apply);
  }, []);
}

/** The app's tab bar. Hidden in a browser; shown (by CSS) only when the site runs as an installed app. */
function BottomNav() {
  const { user } = useAuth();
  const items: { to: string; icon: IconName; label: string; end?: boolean }[] = [
    { to: "/", icon: "home", label: "Home", end: true },
    { to: "/search", icon: "compass", label: "Search" },
    { to: "/post", icon: "plus", label: "Post" },
    { to: "/account", icon: "user", label: user ? "Account" : "Sign in" },
    { to: "/contact", icon: "phone", label: "Contact" },
  ];
  return (
    <nav className="bottom-nav" aria-label="App navigation">
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => (isActive ? "on" : "") + (i.to === "/post" ? " post" : "")}>
          <Icon name={i.icon} size={22} /><span><T>{i.label}</T></span>
        </NavLink>))}
    </nav>
  );
}

function Layout() {
  const { user, logout } = useAuth();
  const { lang, setLang } = useT();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useAppMode();
  useEffect(() => { setOpen(false); window.scrollTo({ top: 0, left: 0, behavior: "instant" }); }, [loc.pathname]);
  return (
    <>
      <header className="site"><div className="wrap bar">
        <Link to="/" aria-label="PropSara home"><Logo /></Link>
        <button className="btn alt menu-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Close menu" : "Open menu"}><Icon name={open ? "close" : "menu"} size={22} /></button>
        <nav className={"main" + (open ? " open" : "")}>
          <NavLink to="/search"><T>Search</T></NavLink>
          {/* <NavLink to="/plot-code">Plot Code</NavLink> */}
          <NavLink to="/tools"><T>Tools</T></NavLink>
          <NavLink to="/contact"><T>Contact</T></NavLink>
          {user && <NavLink to="/account"><T>My account</T></NavLink>}
          {user?.role === "admin" && <NavLink to="/admin"><T>Admin</T></NavLink>}
          {user ? (<button className="link" onClick={logout}><T>Sign out</T></button>)
            : (<Link className="btn alt sm" to="/login"><T>Sign in / Sign up</T></Link>)}
          <button type="button" className="langsw" onClick={() => setLang(lang === "te" ? "en" : "te")} aria-label={lang === "te" ? "Switch to English" : "తెలుగులో చూడండి"}>{lang === "te" ? "English" : "తెలుగు"}</button>
          <Link className="btn sm" to="/post"><T>Post Property</T></Link>
        </nav>
      </div></header>
      <AccountBanner />
      <main><Outlet /></main>
      <CompareTray />
      <BottomNav />
      <footer className="site"><div className="wrap">
        <div className="cols">
          <div>
            <Logo light />
            <p style={{ maxWidth: 320 }}>APCRDA LPS residential and commercial plots in Amaravati, searchable by village, price, facing and size. Talk to us directly on call or WhatsApp.</p>
          </div>
          <div><h4><T>Explore</T></h4><ul>
            <li><Link to="/search"><T>Search plots</T></Link></li>
            <li><Link to="/plot-code"><T>Plot code lookup</T></Link></li><li><Link to="/contact?topic=plot"><T>Buyer requirement</T></Link></li></ul></div>
          <div><h4><T>Account</T></h4><ul>
            <li><Link to="/post"><T>Post property</T></Link></li><li><Link to="/account"><T>My account</T></Link></li>
            <li><Link to="/tools"><T>Buyer tools</T></Link></li><li><Link to="/login"><T>Sign in</T></Link></li></ul></div>
          <div><h4><T>Contact</T></h4><ul>
            <li>{SITE.seller}</li>
            <li><a href={`tel:${SITE.phone}`}>{SITE.phone}</a></li>
            <li><a href={`mailto:${SITE.email}`}>{SITE.email}</a></li>
            <li><a href={waLink("Hi PropSara")} target="_blank" rel="noopener noreferrer"><T>WhatsApp us</T></a></li>
            <li><Link to="/contact"><T>Send a message</T></Link></li></ul></div>
        </div>
        <div className="fine">© {new Date().getFullYear()} {SITE.name}. Listings are indicative; verify documents before purchase. · <Link to="/privacy">Privacy</Link> · <Link to="/terms">Terms</Link> · <Link to="/delete-account">Delete account</Link></div>
      </div></footer>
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
        <Route path="sellers/:id" element={<SellerProfile />} />
        <Route path="locations/:village" element={<Location />} />
        <Route path="map" element={<Navigate to="/search" replace />} />
        <Route path="plot-code" element={<PlotCode />} />
        <Route path="requirement" element={<Navigate to="/contact?topic=plot" replace />} />
        <Route path="contact" element={<Contact />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="saved" element={<Navigate to="/account" replace />} /> {/* old links */}
        <Route path="favorites" element={<Navigate to="/account" replace />} />
        <Route path="tools" element={<Tools />} />
        <Route path="compare" element={<Compare />} />
        <Route path="account" element={<Guard><Account /></Guard>} />
        <Route path="verify-email" element={<VerifyEmail />} />
        <Route path="post" element={<PostProperty />} />
        <Route path="my-listings" element={<Navigate to="/account" replace />} />
        <Route path="enquiries" element={<Navigate to="/account?tab=enquiries" replace />} />
        <Route path="my-listings/:id/edit" element={<Guard><EditProperty /></Guard>} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="terms" element={<Terms />} />
        <Route path="delete-account" element={<DeleteAccountInfo />} />
        <Route path="admin" element={<Guard admin><Admin /></Guard>} />
        <Route path="*" element={<div className="wrap narrow" style={{ padding: "64px 20px" }}><h1><T>Page not found</T></h1><p><Link className="btn" to="/"><T>Back home</T></Link></p></div>} />
      </Route>
    </Routes>
  );
}
