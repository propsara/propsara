import rateLimit from "express-rate-limit";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Config } from "./config.js";

/**
 * Anti-scraping layer. Listings are public by design, so this cannot make copying impossible.
 * It makes bulk copying slow and expensive: bots and AI crawlers are turned away, every client gets a
 * request budget, and seller phone numbers are metered per signed-in account.
 */

/** Crawlers and HTTP libraries that identify themselves. Easy to fake, but it stops the lazy ones. */
const BOT_UA = /(gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|anthropic-ai|ccbot|bytespider|perplexitybot|youbot|amazonbot|applebot-extended|google-extended|cohere-ai|diffbot|omgili|imagesiftbot|scrapy|python-requests|python-urllib|aiohttp|httpx|go-http-client|okhttp|java\/|libwww|wget|curl\/|httpclient|node-fetch|axios|headlesschrome|phantomjs|puppeteer|playwright|selenium)/i;

/** Rejects known bots and clients that send no browser identity at all. Health checks stay open. */
export function botGuard(cfg: Config): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!cfg.rateLimit || req.path === "/health" || req.path.startsWith("/whatsapp/webhook")) return next();
    const ua = String(req.get("user-agent") ?? "");
    if (!ua || BOT_UA.test(ua)) {
      console.warn(`[shield] blocked bot ip=${req.ip} ua="${ua.slice(0, 80)}" ${req.method} ${req.originalUrl.slice(0, 100)}`);
      return void res.status(403).json({ error: "Automated access is not allowed. See our terms of use." });
    }
    next();
  };
}

const json429 = { error: "Too many requests. Please slow down and try again in a few minutes." };
const passthrough: RequestHandler = (_q, _s, n) => n();

/** Every client gets a generous budget for normal browsing, and a much smaller one for pulling plot details. */
export function apiLimiters(cfg: Config): { general: RequestHandler; detail: RequestHandler } {
  if (!cfg.rateLimit) return { general: passthrough, detail: passthrough };
  const base = { standardHeaders: true, legacyHeaders: false, message: json429 } as const;
  return {
    general: rateLimit({ ...base, windowMs: 10 * 60 * 1000, limit: 600 }),
    // Plot pages, seller pages and photos: what a scraper walks id by id.
    detail: rateLimit({ ...base, windowMs: 60 * 60 * 1000, limit: 400 }),
  };
}

/** How many different sellers' phone numbers one signed-in account may reveal per day. */
export const contactQuota = (cfg: Config) => cfg.contactViewsPerDay ?? 30;
