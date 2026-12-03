import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./auth";
import { LangProvider } from "./i18n";
import { CompareProvider } from "./compare";
import App from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <LangProvider>
        <AuthProvider>
          <CompareProvider><App /></CompareProvider>
        </AuthProvider>
      </LangProvider>
    </BrowserRouter>
  </StrictMode>,
);

// Lets the site install as an app and receive notifications. Needs HTTPS (localhost counts).
// Production only: in development the worker would serve stale source files from its cache.
if (import.meta.env.PROD && "serviceWorker" in navigator) window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
