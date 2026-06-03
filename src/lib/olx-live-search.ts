import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { BrowserContext } from "playwright";
import { priceToEur } from "@/lib/currency";
import { analyzeOlxListings } from "@/lib/search-analytics";
import type {
  OlxLiveAnalytics,
  OlxLiveListing,
  OlxLiveSearchResponse,
} from "@/lib/search-types";
import { OLX_BROWSER_USER_AGENT, OLX_ORIGIN } from "@/scrapers/olx/browser-fetch";

export type OlxConditionFilter = "all" | "new" | "used";
export type OlxListingTypeFilter = "all" | "sell" | "rent" | "buy";

export type OlxLiveSearchParams = {
  query: string;
  categoryId?: number | null;
  priceFrom?: number | null;
  priceTo?: number | null;
  condition?: OlxConditionFilter;
  listingType?: OlxListingTypeFilter;
  pageCount?: number;
  itemLimit?: number;
  hasPriceOnly?: boolean;
};

export type {
  OlxLiveAnalytics,
  OlxLiveListing,
  OlxLiveSearchResponse,
  PriceStats,
  GroupStat,
  PriceBucket,
} from "@/lib/search-types";

export { analyzeOlxListings } from "@/lib/search-analytics";

type SearchCandidate = {
  id: string;
  title: string | null;
  priceBam: number | null;
  condition: "NEW" | "USED" | null;
  imageUrls: string[];
  originalUrl: string;
};

const BIH_CITIES = [
  "Sarajevo",
  "Tuzla",
  "Mostar",
  "Banja Luka",
  "Zenica",
  "Bijeljina",
  "Bihać",
  "Prijedor",
  "Brčko",
  "Cazin",
  "Livno",
  "Travnik",
  "Kakanj",
  "Kalesija",
  "Gradiška",
  "Trebinje",
  "Zavidovići",
  "Gračanica",
  "Zvornik",
  "Derventa",
  "Novi Grad",
  "Ilidža",
  "Visoko",
  "Goražde",
  "Konjic",
  "Jajce",
  "Bugojno",
  "Srebrenik",
  "Lukavac",
  "Tešanj",
  "Maglaj",
  "Žepče",
  "Gradačac",
  "Doboj",
  "Prnjavor",
  "Čapljina",
  "Čitluk",
  "Široki Brijeg",
  "Ljubuški",
  "Grude",
  "Posušje",
  "Orašje",
  "Odžak",
  "Modriča",
  "Teslić",
  "Laktaši",
  "Rogatica",
  "Foča",
  "Višegrad",
  "Pale",
  "Vogošća",
  "Hadžići",
  "Ilijaš",
  "Breza",
  "Olovo",
  "Kladanj",
  "Živinice",
  "Banovići",
  "Srebrenica",
  "Bratunac",
  "Milići",
];

function clampInteger(value: number | undefined, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value ?? fallback)));
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseLooseNumber(text: string): number | null {
  const normalized = text.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? n : null;
}

function parseBamPrice(text: string): number | null {
  const m = text.match(/(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:KM|BAM)\b/i);
  if (!m) return null;
  return parseLooseNumber(m[1]);
}

function parseCondition(text: string): "NEW" | "USED" | null {
  if (/\bNovo\b/i.test(text)) return "NEW";
  if (/\b(Polovno|Korišteno|Koristeno)\b/i.test(text)) return "USED";
  return null;
}

function parseCountAfterLabel(text: string, label: string): number | null {
  const re = new RegExp(`${label}:?\\s*([\\d.\\s]+)`, "i");
  const m = text.match(re);
  if (!m) return null;
  return parseLooseNumber(m[1]);
}

function cleanTitle(value: string | null | undefined): string | null {
  const cleaned = (value ?? "")
    .replace(/\s+-\s+OLX\.ba.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function absoluteOlxUrl(raw: string): string {
  try {
    return new URL(raw, OLX_ORIGIN).toString();
  } catch {
    return raw;
  }
}

function normalizeImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim().split(/\s+/)[0];
  if (!first || first.startsWith("data:") || first.includes(".svg")) return null;
  return absoluteOlxUrl(first);
}

function imageUrlsFrom($: cheerio.CheerioAPI, root?: cheerio.Cheerio<AnyNode>): string[] {
  const out = new Set<string>();
  const metaImage = normalizeImageUrl($('meta[property="og:image"]').attr("content"));
  if (metaImage) out.add(metaImage);

  const scope = root ?? $("body");
  scope.find("img").each((_, img) => {
    const src =
      normalizeImageUrl($(img).attr("src")) ??
      normalizeImageUrl($(img).attr("data-src")) ??
      normalizeImageUrl($(img).attr("srcset"));
    if (!src) return;
    if (/logo|avatar|profile|placeholder|icon/i.test(src)) return;
    out.add(src);
  });

  return [...out].slice(0, 8);
}

function meaningfulTitleFromText(text: string): string | null {
  const ignored = /^(OLX SHOP|Dostupno odmah|Novo|Polovno|Korišteno|Koristeno|Izdvojeno|Hitno|Top|KM|Prije|Danas|Jučer|Jucer)$/i;
  const bits = text
    .split(/\n+/)
    .map((bit) => bit.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  return (
    bits.find((bit) => bit.length >= 4 && bit.length <= 160 && !ignored.test(bit) && parseBamPrice(bit) == null) ??
    null
  );
}

function parseSearchCandidates(html: string): SearchCandidate[] {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const candidates: SearchCandidate[] = [];

  $('a[href*="/artikal/"]').each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    const id = href.match(/\/artikal\/(\d+)/)?.[1];
    if (!id || seen.has(id)) return;
    seen.add(id);

    const anchor = $(el);
    const blockText = anchor.text().replace(/[ \t\u00A0]+/g, " ").trim();
    const title =
      cleanTitle(anchor.find("strong,h1,h2,h3,h4").first().text()) ??
      cleanTitle(meaningfulTitleFromText(anchor.text()));

    candidates.push({
      id,
      title,
      priceBam: parseBamPrice(blockText),
      condition: parseCondition(blockText),
      imageUrls: imageUrlsFrom($, anchor),
      originalUrl: absoluteOlxUrl(href),
    });
  });

  return candidates;
}

function visibleLines($: cheerio.CheerioAPI): string[] {
  const body = $("body").clone();
  body.find("script,style,noscript,svg").remove();
  return body
    .text()
    .replace(/\u00A0/g, " ")
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function isPlausibleLocation(text: string): boolean {
  if (text.length < 2 || text.length > 80) return false;
  if (/\d{3,}|KM|BAM|OLX|Pretraga|Kategor|Detaljni|Opis|Pregledi|Obnovljen|Prijavi|Poruka|Spasi|Podijeli/i.test(text)) {
    return false;
  }
  return /[A-Za-zČĆŠĐŽčćšđž]/.test(text);
}

function extractLocation($: cheerio.CheerioAPI, lines: string[], bodyText: string): string | null {
  const selectors = [
    ".btn-pill.city",
    ".city.btn-pill",
    '[class~="btn-pill"][class~="city"]',
    '[class*="location"]',
    '[class*="Location"]',
    'a[href*="cities="]',
    'a[href*="mjesto="]',
  ];

  for (const selector of selectors) {
    const value = $(selector).first().text().replace(/\s+/g, " ").trim();
    if (isPlausibleLocation(value)) return value;
  }

  const labelIndex = lines.findIndex((line) => /^(Lokacija|Mjesto|Grad)$/i.test(line));
  if (labelIndex >= 0) {
    const value = lines.slice(labelIndex + 1).find(isPlausibleLocation);
    if (value) return value;
  }

  const cityRegex = new RegExp(
    "\\b(" + BIH_CITIES.map((city) => city.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")).join("|") + ")\\b",
    "i",
  );
  const matchedCity = bodyText.match(cityRegex)?.[1];
  if (!matchedCity) return null;

  return (
    lines.find((line) => line.includes(matchedCity) && isPlausibleLocation(line)) ??
    matchedCity
  );
}

function extractCategoryPath($: cheerio.CheerioAPI): string | null {
  const seen = new Set<string>();
  const crumbs: string[] = [];

  $('a[href*="category_id="], nav a').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (!text || seen.has(text) || /OLX|Početna|Pocetna/i.test(text)) return;
    seen.add(text);
    crumbs.push(text);
  });

  return crumbs.length > 0 ? crumbs.slice(0, 6).join(" / ") : null;
}

function extractSellerName(lines: string[]): string | null {
  const shopIndex = lines.findIndex((line) => /^(OLX shop|Registrovani Trgovac)$/i.test(line));
  if (shopIndex < 0) return null;
  return lines
    .slice(shopIndex + 1, shopIndex + 5)
    .find((line) => line.length >= 2 && line.length <= 80 && !/^(Profil|Kontakt|Broj|Poruka)$/i.test(line)) ?? null;
}

function parseDetailHtml(html: string, candidate: SearchCandidate): OlxLiveListing {
  const $ = cheerio.load(html);
  const lines = visibleLines($);
  const bodyText = lines.join("\n");
  const detailTitle =
    cleanTitle($("h1").first().text()) ??
    cleanTitle($('meta[property="og:title"]').attr("content")) ??
    candidate.title ??
    `OLX listing ${candidate.id}`;

  const priceFromDetail =
    parseBamPrice($('[class*="price"], [class*="Price"]').first().text()) ??
    parseBamPrice(bodyText) ??
    candidate.priceBam;
  const condition = parseCondition(bodyText) ?? candidate.condition;
  const imageUrls = [...new Set([...imageUrlsFrom($), ...candidate.imageUrls])].slice(0, 8);
  const isShop = /\bOLX shop\b/i.test(bodyText);
  const sellerType = isShop
    ? "OLX shop"
    : /Registrovani Trgovac/i.test(bodyText)
      ? "Registered trader"
      : null;

  return {
    id: candidate.id,
    title: detailTitle,
    priceBam: priceFromDetail,
    priceEur: priceFromDetail != null ? roundMoney(priceToEur(priceFromDetail, "BAM")) : null,
    currency: "BAM",
    condition,
    location: extractLocation($, lines, bodyText),
    imageUrls,
    originalUrl: candidate.originalUrl,
    categoryPath: extractCategoryPath($),
    views: parseCountAfterLabel(bodyText, "Pregledi"),
    refreshedAtSource: bodyText.match(/Obnovljen:?\s*([^\n]+)/i)?.[1]?.trim() ?? null,
    sellerName: extractSellerName(lines),
    sellerType,
    isShop,
    hasDelivery: /Dostupno odmah|OLX dostava|Brza dostava/i.test(bodyText),
    isPromoted: /Izdvojeno|Top artik/i.test(bodyText),
  };
}

async function scrapeDetailPage(ctx: BrowserContext, candidate: SearchCandidate): Promise<OlxLiveListing> {
  const page = await ctx.newPage();
  try {
    await page.goto(candidate.originalUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page
      .waitForFunction(
        "!!document.querySelector('h1') && document.querySelector('h1').textContent.trim().length > 0",
        undefined,
        { timeout: 12_000 },
      )
      .catch(() => {});
    await page.waitForTimeout(500);
    return parseDetailHtml(await page.content(), candidate);
  } catch {
    return {
      id: candidate.id,
      title: candidate.title ?? `OLX listing ${candidate.id}`,
      priceBam: candidate.priceBam,
      priceEur: candidate.priceBam != null ? roundMoney(priceToEur(candidate.priceBam, "BAM")) : null,
      currency: "BAM",
      condition: candidate.condition,
      location: null,
      imageUrls: candidate.imageUrls,
      originalUrl: candidate.originalUrl,
      categoryPath: null,
      views: null,
      refreshedAtSource: null,
      sellerName: null,
      sellerType: null,
      isShop: false,
      hasDelivery: false,
      isPromoted: false,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runWorker() {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, runWorker));
  return results;
}

function buildOlxSearchUrl(params: OlxLiveSearchParams, page: number): string {
  const sp = new URLSearchParams({
    q: params.query.trim(),
    sort_by: "price",
    sort_order: "desc",
  });
  if (page > 1) sp.set("page", String(page));

  if (params.categoryId) sp.set("category_id", String(params.categoryId));
  if (params.priceFrom != null) sp.set("price_from", String(params.priceFrom));
  if (params.priceTo != null) sp.set("price_to", String(params.priceTo));
  if (params.hasPriceOnly) sp.set("has_price", "1");
  if (params.condition === "new") sp.set("state", "1");
  if (params.condition === "used") sp.set("state", "2");
  if (params.listingType && params.listingType !== "all") sp.set("listing_type", params.listingType);

  return `${OLX_ORIGIN}/pretraga?${sp.toString()}`;
}

export async function searchOlxLive(params: OlxLiveSearchParams): Promise<OlxLiveSearchResponse> {
  const pageCount = clampInteger(params.pageCount, 1, 3, 1);
  const itemLimit = clampInteger(params.itemLimit, 6, 60, 24);
  const normalizedParams = {
    ...params,
    query: params.query.trim(),
    pageCount,
    itemLimit,
    condition: params.condition ?? "all",
    listingType: params.listingType ?? "sell",
    hasPriceOnly: params.hasPriceOnly ?? true,
  };

  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const candidates: SearchCandidate[] = [];
  const seen = new Set<string>();

  try {
    const ctx = await browser.newContext({
      userAgent: OLX_BROWSER_USER_AGENT,
      locale: "bs-BA",
      extraHTTPHeaders: { "Accept-Language": "bs-BA,bs;q=0.9,hr;q=0.8,en;q=0.7" },
    });
    const listPage = await ctx.newPage();

    for (let pageNo = 1; pageNo <= pageCount && candidates.length < itemLimit; pageNo++) {
      const url = buildOlxSearchUrl(normalizedParams, pageNo);
      await listPage.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await listPage.waitForSelector('a[href*="/artikal/"]', { timeout: 18_000 }).catch(() => {});
      await listPage.waitForTimeout(900);

      const pageCandidates = parseSearchCandidates(await listPage.content());
      for (const candidate of pageCandidates) {
        if (seen.has(candidate.id)) continue;
        seen.add(candidate.id);
        candidates.push(candidate);
        if (candidates.length >= itemLimit) break;
      }
      if (pageCandidates.length === 0) break;
    }

    await listPage.close().catch(() => {});

    const detailCandidates = candidates.slice(0, itemLimit);
    const results = await runWithConcurrency(detailCandidates, 4, async (candidate) => scrapeDetailPage(ctx, candidate));
    await ctx.close().catch(() => {});

    return {
      query: normalizedParams.query,
      searchUrl: buildOlxSearchUrl(normalizedParams, 1),
      fetchedAt: new Date().toISOString(),
      results,
      analytics: analyzeOlxListings(results),
    };
  } finally {
    await browser.close();
  }
}
