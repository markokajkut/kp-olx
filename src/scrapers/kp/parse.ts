import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { ScrapedItem } from "../types";

export const KP_BASE = "https://www.kupujemprodajem.com";
export const KP_DEFAULT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export function absolutizeKp(href: string): string {
  if (href.startsWith("http")) return href;
  if (href.startsWith("//")) return `https:${href}`;
  return `${KP_BASE}${href.startsWith("/") ? "" : "/"}${href}`;
}

export function extractKpId(href: string): string | null {
  const normalized = href.split("?")[0]?.split("#")[0] ?? href;
  const oglasMatch = normalized.match(/\/oglas\/(\d+)\/?$/);
  if (oglasMatch) return oglasMatch[1];
  const legacyMatch = normalized.match(/\/oglas\/[^/]+\/(\d+)\/?$/);
  if (legacyMatch) return legacyMatch[1];
  const tailMatch = normalized.match(/\/(\d{6,})\/?$/);
  return tailMatch?.[1] ?? null;
}

/** Category path from listing URL, e.g. mobilni-telefoni/samsung or konzole-i-igrice/xbox-delovi-i-oprema */
export function extractCategoryFromKpUrl(url: string): string | null {
  try {
    const pathname = new URL(absolutizeKp(url)).pathname;
    let segments = pathname.split("/").filter(Boolean);
    const reserved = new Set([
      "pretraga",
      "svi-oglasi",
      "ocene",
      "postavljanje-oglasa",
      "oglas",
    ]);

    const oglasIdx = segments.indexOf("oglas");
    if (oglasIdx >= 0) {
      segments = segments.slice(0, oglasIdx);
    } else if (segments.length > 1) {
      segments = segments.slice(0, -1);
    }

    segments = segments.filter((seg) => !reserved.has(seg.toLowerCase()) && !/^\d+$/.test(seg));
    if (segments.length === 0) return null;
    return segments.join("/");
  } catch {
    return null;
  }
}

function titleFromKpUrl(href: string): string | null {
  const slug = href.split("/oglas/")[0]?.split("/").filter(Boolean).pop();
  if (!slug || slug.length < 2) return null;
  return slug.replace(/-/g, " ").replace(/\s+/g, " ").trim();
}

function detectLastPage($: cheerio.CheerioAPI, sellerId?: string): number {
  let lastPage = 1;

  if (sellerId) {
    const sellerPattern = new RegExp(`/svi-oglasi/${sellerId}/\\d+(?:\\?[^"']*)?`);
    $("a[href]").each((_, el) => {
      const href = decodeURIComponent($(el).attr("href") ?? "");
      if (!sellerPattern.test(href)) return;
      const pageMatch = href.match(/[?&]page=(\d+)/);
      const pathMatch = href.match(new RegExp(`/svi-oglasi/${sellerId}/(\\d+)`));
      const page = Number.parseInt(pageMatch?.[1] ?? pathMatch?.[1] ?? "1", 10);
      if (Number.isFinite(page) && page > lastPage) lastPage = page;
    });
  }

  $("a[href*='page=']").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const pm = href.match(/[?&]page=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > lastPage) lastPage = p;
    }
  });

  const pageNums = $("li a, span a, nav a, a")
    .filter((_, el) => /^\d+$/.test($(el).text().trim()))
    .map((_, el) => Number.parseInt($(el).text().trim(), 10))
    .get()
    .filter((n) => Number.isFinite(n) && n > 0);
  if (pageNums.length > 0) {
    const maxP = Math.max(...pageNums);
    if (maxP > lastPage) lastPage = maxP;
  }

  return lastPage;
}

function parseAdItemRow(
  $: cheerio.CheerioAPI,
  row: cheerio.Cheerio<AnyNode>,
  seen: Set<string>,
): ScrapedItem | null {
  const link = row.find("a[href*='/oglas/']").first();
  const href = link.attr("href");
  if (!href) return null;

  const id = extractKpId(href);
  if (!id || seen.has(id)) return null;

  let title =
    row.find("[class*='__name'], [class*='Name']").first().text().trim() ||
    row.find("h2, h3, [class*='title'], [class*='Title']").first().text().trim() ||
    link.attr("title")?.trim() ||
    titleFromKpUrl(href) ||
    "";
  title = title.replace(/\s+/g, " ").slice(0, 500);
  if (title.length < 2) return null;

  seen.add(id);

  const priceText =
    row.find("[class*='priceText'], [class*='__price'], [class*='Price']").first().text().trim() ||
    null;
  const parsed = priceText ? parseKpPrice(priceText) : null;

  const location =
    row
      .find("[class*='originAndPromoLocation'], [class*='location'], [class*='Location']")
      .first()
      .text()
      .trim() || null;

  const images: string[] = [];
  row.find("img").each((_, img) => {
    const src = $(img).attr("src") || $(img).attr("data-src");
    if (src && !src.includes("svg") && !src.includes("logo") && !src.includes("icon")) {
      images.push(absolutizeKp(src));
    }
  });

  return {
    externalId: id,
    platform: "KP",
    title,
    price: parsed?.price ?? null,
    currency: parsed?.currency ?? "RSD",
    condition: null,
    location,
    imageUrls: images,
    originalUrl: absolutizeKp(href),
    metadata: null,
  };
}

export function parseKpPrice(text: string): { price: number; currency: "EUR" | "RSD" } | null {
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

export function parseKpListHtml(
  html: string,
  options?: { sellerId?: string },
): { items: ScrapedItem[]; lastPage: number } {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const items: ScrapedItem[] = [];

  $("[class*='AdItem']").each((_, el) => {
    const item = parseAdItemRow($, $(el), seen);
    if (item) items.push(item);
  });

  if (items.length === 0) {
    $("a[href*='/oglas/']").each((_, el) => {
      const row = $(el).closest("[class*='AdItem'], article, li, tr, section");
      const item = parseAdItemRow($, row.length ? row : $(el).parent(), seen);
      if (item) items.push(item);
    });
  }

  return { items, lastPage: detectLastPage($, options?.sellerId) };
}

export type ParsedSellerUrl = {
  username: string;
  sellerId: string;
  page: number;
  baseUrl: string;
};

export function parseSellerCorpusUrl(url: string): ParsedSellerUrl {
  const u = new URL(url);
  const parts = u.pathname.split("/").filter(Boolean);
  const sviIdx = parts.indexOf("svi-oglasi");
  if (sviIdx < 1 || parts.length < sviIdx + 3) {
    throw new Error(`Invalid KP seller URL: ${url}`);
  }

  const username = parts[sviIdx - 1];
  const sellerId = parts[sviIdx + 1];
  const page = Number.parseInt(parts[sviIdx + 2] ?? "1", 10) || 1;

  if (!u.searchParams.has("currency")) u.searchParams.set("currency", "eur");
  if (!u.searchParams.has("type")) u.searchParams.set("type", "sell");
  u.searchParams.set("page", String(page));

  return { username, sellerId, page, baseUrl: u.toString() };
}

export function sellerCorpusPageUrl(parsed: ParsedSellerUrl, page: number): string {
  const u = new URL(parsed.baseUrl);
  const parts = u.pathname.split("/").filter(Boolean);
  const sviIdx = parts.indexOf("svi-oglasi");
  parts[sviIdx + 2] = String(page);
  u.pathname = `/${parts.join("/")}`;
  u.searchParams.set("page", String(page));
  if (!u.searchParams.has("currency")) u.searchParams.set("currency", "eur");
  if (!u.searchParams.has("type")) u.searchParams.set("type", "sell");
  return u.toString();
}
