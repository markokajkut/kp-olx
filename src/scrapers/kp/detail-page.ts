import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import { absolutizeKp, extractCategoryFromKpUrl, extractKpId, parseKpPrice } from "./parse";
import { parseKpPostedAtSource } from "./posted-at";

export type KpDetailData = {
  externalId: string;
  title: string;
  description: string | null;
  price: number | null;
  currency: "RSD" | "EUR";
  condition: string | null;
  location: string | null;
  category: string | null;
  postedAt: string | null;
  postedAtSource: string | null;
  imageUrls: string[];
  originalUrl: string;
};

function extractCondition($: CheerioAPI): string | null {
  const adInfo = $("[class*='adInfoBox']").first();
  if (!adInfo.length) return null;

  const holder = adInfo.find("[class*='conditionAndAvailableAdHolder']").first();
  if (!holder.length) return null;

  const text = holder.children("div").first().text().replace(/\s+/g, " ").trim();
  return text || null;
}

function extractDescription($: CheerioAPI): string | null {
  const holder = $("[class*='descriptionHolder']").first();
  if (!holder.length) return null;

  const sectionContent = holder.find("[class*='sectionContent']").first();
  if (!sectionContent.length) return null;

  const inner = sectionContent.children("div").first();
  const text = inner.text().replace(/\s+/g, " ").trim();
  return text ? text.slice(0, 8000) : null;
}

function extractPostedSource($: CheerioAPI): string | null {
  const adInfo = $("[class*='adInfoBox']").first();
  if (!adInfo.length) return null;

  const statHolder = adInfo.find("[class*='infoStatHolder']").first();
  if (!statHolder.length) return null;

  const text = statHolder.children("div").eq(2).text().replace(/\s+/g, " ").trim();
  return text || null;
}

export function parseKpDetailHtml(html: string, fallbackUrl: string): KpDetailData | null {
  const $ = cheerio.load(html);
  const text = $.root().text().replace(/\s+/g, " ").trim();

  const canonical =
    $('link[rel="canonical"]').attr("href") ||
    $('meta[property="og:url"]').attr("content") ||
    fallbackUrl;
  const originalUrl = absolutizeKp(canonical);

  const externalId =
    extractKpId(originalUrl) ||
    (text.match(/ID\s*Oglasa[:\s]*#?(\d+)/i)?.[1] ?? null);
  if (!externalId) return null;

  const title =
    $("h1").first().text().trim() ||
    $('meta[property="og:title"]').attr("content")?.trim() ||
    null;
  if (!title) return null;

  let price: number | null = null;
  let currency: "RSD" | "EUR" = "RSD";

  const priceSelectors = [
    "[class*='priceText']",
    "[class*='inlinePrice']",
    "[class*='price']",
    "[itemprop='price']",
  ];
  for (const sel of priceSelectors) {
    const priceText = $(sel).first().text().trim();
    const parsed = parseKpPrice(priceText);
    if (parsed) {
      price = parsed.price;
      currency = parsed.currency;
      break;
    }
  }

  if (price == null) {
    const bodyPrice = parseKpPrice(text.slice(0, 2000));
    if (bodyPrice) {
      price = bodyPrice.price;
      currency = bodyPrice.currency;
    }
  }

  const condition = extractCondition($);

  let location: string | null = null;
  const locationMatch = text.match(/Lokacija[:\s]+([^\.]+?)(?:\s+ID|\s+Pošaljite|$)/i);
  if (locationMatch) {
    location = locationMatch[1].trim();
  }

  const description = extractDescription($);
  const postedAtSource = extractPostedSource($);
  const posted = postedAtSource
    ? parseKpPostedAtSource(postedAtSource)
    : { postedAt: null as string | null, postedAtSource: null as string | null };

  const imageUrls: string[] = [];
  $("img").each((_, img) => {
    const src = $(img).attr("src") || $(img).attr("data-src");
    if (!src || src.includes("logo") || src.includes("icon") || src.includes("svg")) return;
    const full = absolutizeKp(src);
    if (!imageUrls.includes(full)) imageUrls.push(full);
  });

  const ogImage = $('meta[property="og:image"]').attr("content");
  if (ogImage) {
    const full = absolutizeKp(ogImage);
    if (!imageUrls.includes(full)) imageUrls.unshift(full);
  }

  return {
    externalId,
    title: title.replace(/\s+/g, " ").slice(0, 500),
    description,
    price,
    currency,
    condition,
    location,
    category: extractCategoryFromKpUrl(originalUrl),
    postedAt: posted.postedAt,
    postedAtSource: postedAtSource ?? posted.postedAtSource,
    imageUrls: imageUrls.slice(0, 12),
    originalUrl,
  };
}
