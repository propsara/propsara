import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Polling: file events are unreliable when the repo lives on the Windows drive under WSL.
  server: { port: 5173, watch: { usePolling: true, interval: 300 }, proxy: { "/api": "http://localhost:4000" } },
});
