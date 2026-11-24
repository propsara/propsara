import type { IncomingMessage, ServerResponse } from "node:http";
import { boot } from "../src/bootstrap.js";

// Vercel serverless entry. vercel.json rewrites every /api/* request here.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const { app } = await boot();
    app(req, res);
  } catch (e) {
    console.error("Startup failed", e);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: "Service unavailable" }));
  }
}
