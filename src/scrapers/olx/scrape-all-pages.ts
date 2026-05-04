import * as cheerio from "cheerio";
import { OLX_BROWSER_USER_AGENT, OLX_ORIGIN } from "./browser-fetch";
import type { ScrapedItem } from "../types";

function parseBamPrice(text: string): number | null {
  const cleaned = text.replace(/\s/g, "");
  const m = cleaned.match(/([\d.]+,?\d*)\s*KM/i) ?? cleaned.match(/([\d.]+)\s*KM/i);
  if (!m) return null;
  const raw = m[1].replace(/\./g, "").replace(",", ".");
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

function parseCondition(text: string): string | null {
  if (/\bNovo\b/i.test(text)) return "NEW";
  if (/\bPolovno\b/i.test(text)) return "USED";
  return null;
}

function parseOlxHtml(html: string): { items: ScrapedItem[]; lastPage: number } {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const items: ScrapedItem[] = [];

  $('a[href*="artikal"]').each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    const m = href.match(/\/artikal\/(\d+)/);
    if (!m) return;
    const externalId = m[1];
    if (seen.has(externalId)) return;
    seen.add(externalId);

    const absUrl = href.startsWith("http")
      ? href
      : `${OLX_ORIGIN}${href.startsWith("/") ? "" : "/"}${href}`;

    let title =
      $(el).find("strong").first().text().trim() ||
      $(el).find("h2, h3, h4").first().text().trim();
    if (!title) {
      const bits = $(el).text().split(/\n/).map((s) => s.trim()).filter(Boolean);
      title = bits.find((b) => b.length > 5 && !/^\d/.test(b)) ?? bits[0] ?? "";
    }
    if (!title || title.length < 2) return;

    const blockText = $(el).text().replace(/\s+/g, " ").trim();
    const price = parseBamPrice(blockText);
    const condition = parseCondition(blockText);

    const images: string[] = [];
    $(el).find("img").each((_, img) => {
      const src = $(img).attr("src") || $(img).attr("data-src");
      if (src && !src.includes("svg") && !src.includes("slide")) {
        const abs = src.startsWith("http") ? src : `${OLX_ORIGIN}${src.startsWith("/") ? "" : "/"}${src}`;
        images.push(abs);
      }
    });

    items.push({
      externalId,
      platform: "OLX",
      title: title.slice(0, 500),
      price,
      currency: "BAM",
      condition,
      location: null,
      imageUrls: images,
      originalUrl: absUrl,
      metadata: null,
    });
  });

  let lastPage = 1;
  $("a").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const pm = href.match(/[?&]page=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > lastPage) lastPage = p;
    }
  });
  const pageNums = $("li, span, a")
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

export async function scrapeOlxAllPages(
  searchUrl: string,
  onProgress?: (page: number, total: number, count: number) => void,
): Promise<ScrapedItem[]> {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const all: ScrapedItem[] = [];
  const globalSeen = new Set<string>();

  try {
    const ctx = await browser.newContext({
      userAgent: OLX_BROWSER_USER_AGENT,
      locale: "bs-BA",
      extraHTTPHeaders: { "Accept-Language": "bs-BA,bs;q=0.9,hr;q=0.8,en;q=0.7" },
    });
    const page = await ctx.newPage();

    const firstUrl = setPageInUrl(searchUrl, 1);
    await page.goto(firstUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForSelector('a[href*="/artikal/"]', { timeout: 45_000 }).catch(() => {});
    await page.waitForTimeout(2000);
    const firstHtml = await page.content();
    const first = parseOlxHtml(firstHtml);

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
      await page.goto(pUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForSelector('a[href*="/artikal/"]', { timeout: 30_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const html = await page.content();
      const parsed = parseOlxHtml(html);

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
