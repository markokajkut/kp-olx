import * as cheerio from "cheerio";
import type { ScrapedItem } from "../types";

const KP_BASE = "https://www.kupujemprodajem.com";
const DEFAULT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function absolutize(href: string): string {
  if (href.startsWith("http")) return href;
  if (href.startsWith("//")) return `https:${href}`;
  return `${KP_BASE}${href.startsWith("/") ? "" : "/"}${href}`;
}

function extractId(href: string): string | null {
  const m = href.match(/\/oglas\/[^/]*\/(\d+)/) ?? href.match(/\/(\d{6,})\/?$/);
  return m?.[1] ?? null;
}

function parseKpPrice(text: string): { price: number; currency: "EUR" | "RSD" } | null {
  if (!text) return null;
  const cleaned = text.replace(/\s+/g, " ").trim();

  const eurMatch = cleaned.match(/([\d.,]+)\s*€/);
  if (eurMatch) {
    const raw = eurMatch[1].replace(/\./g, "").replace(",", ".");
    const n = Number.parseFloat(raw);
    if (Number.isFinite(n)) return { price: n, currency: "EUR" };
  }

  const dinMatch = cleaned.match(/([\d.,]+)\s*din/i);
  if (dinMatch) {
    const raw = dinMatch[1].replace(/\./g, "").replace(",", ".");
    const n = Number.parseFloat(raw);
    if (Number.isFinite(n)) return { price: n, currency: "RSD" };
  }

  const digits = cleaned.replace(/[^\d]/g, "");
  if (digits && digits.length >= 2) {
    const n = Number.parseInt(digits, 10);
    if (Number.isFinite(n) && n > 0) return { price: n, currency: "RSD" };
  }

  return null;
}

function parseKpHtml(html: string): { items: ScrapedItem[]; lastPage: number } {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const items: ScrapedItem[] = [];

  $("a[href*='/oglas/']").each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    const id = extractId(href);
    if (!id || seen.has(id)) return;
    seen.add(id);

    const row = $(el).closest("article, li, tr, section, div[class*='Ad']");

    let title =
      $(el).text().trim() ||
      row.find("h2, h3, .title, [class*='title']").first().text().trim();
    if (!title || title.length < 2) return;
    title = title.replace(/\s+/g, " ").slice(0, 500);

    const priceText =
      row.find("[class*='price'], .price, .Price, [class*='Price']").first().text().trim() || null;
    const parsed = priceText ? parseKpPrice(priceText) : null;

    const location =
      row.find("[class*='location'], .location, [class*='Location']").first().text().trim() || null;

    const images: string[] = [];
    row.find("img").each((_, img) => {
      const src = $(img).attr("src") || $(img).attr("data-src");
      if (src && !src.includes("svg") && !src.includes("logo") && !src.includes("icon")) {
        images.push(absolutize(src));
      }
    });

    items.push({
      externalId: id,
      platform: "KP",
      title,
      price: parsed?.price ?? null,
      currency: parsed?.currency ?? "RSD",
      condition: null,
      location,
      imageUrls: images,
      originalUrl: absolutize(href),
      metadata: null,
    });
  });

  let lastPage = 1;
  $("a[href*='page=']").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const pm = href.match(/[?&]page=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > lastPage) lastPage = p;
    }
  });
  const pageNums = $("li a, span a, nav a")
    .filter((_, el) => /^\d+$/.test($(el).text().trim()))
    .map((_, el) => Number.parseInt($(el).text().trim(), 10))
    .get()
    .filter((n) => Number.isFinite(n) && n > 0);
  if (pageNums.length > 0) {
    const maxP = Math.max(...pageNums);
    if (maxP > lastPage) lastPage = maxP;
  }

  return { items, lastPage };
}

function setPageInUrl(searchUrl: string, page: number): string {
  const u = new URL(searchUrl);
  u.searchParams.set("page", String(page));
  return u.toString();
}

export async function scrapeKpAllPages(
  searchUrl: string,
  onProgress?: (page: number, total: number, count: number) => void,
): Promise<ScrapedItem[]> {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const all: ScrapedItem[] = [];
  const globalSeen = new Set<string>();

  try {
    const ctx = await browser.newContext({
      userAgent: DEFAULT_UA,
      locale: "sr-RS",
      extraHTTPHeaders: { "Accept-Language": "sr-RS,sr;q=0.9,en;q=0.8" },
    });
    const page = await ctx.newPage();

    const firstUrl = setPageInUrl(searchUrl, 1);
    await page.goto(firstUrl, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(2000);
    const firstHtml = await page.content();
    const first = parseKpHtml(firstHtml);

    for (const item of first.items) {
      if (!globalSeen.has(item.externalId)) {
        globalSeen.add(item.externalId);
        all.push(item);
      }
    }
    const totalPages = first.lastPage;
    onProgress?.(1, totalPages, all.length);

    for (let p = 2; p <= totalPages; p++) {
      const pUrl = setPageInUrl(searchUrl, p);
      await page.goto(pUrl, { waitUntil: "networkidle", timeout: 60_000 });
      await page.waitForTimeout(1500);
      const html = await page.content();
      const parsed = parseKpHtml(html);

      for (const item of parsed.items) {
        if (!globalSeen.has(item.externalId)) {
          globalSeen.add(item.externalId);
          all.push(item);
        }
      }
      onProgress?.(p, totalPages, all.length);

      if (parsed.items.length === 0) break;
    }

    await ctx.close();
  } finally {
    await browser.close();
  }
  return all;
}
