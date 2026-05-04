import { Prisma, type Platform } from "@prisma/client";
import { prismaClient } from "./db";
import { priceToEur } from "./currency";
import { scrapeOlxAllPages } from "@/scrapers/olx/scrape-all-pages";
import { scrapeKpAllPages } from "@/scrapers/kp/scrape-all-pages";
import type { ScrapedItem } from "@/scrapers/types";

function detectPlatform(url: string): Platform {
  if (url.includes("kupujemprodajem.com")) return "KP";
  return "OLX";
}

function extractQueryFromUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.searchParams.get("q") || u.searchParams.get("keywords") || "";
  } catch {
    return "";
  }
}

function toDecimal(n: number): Prisma.Decimal {
  return new Prisma.Decimal(n);
}

export async function createOrGetSavedSearch(
  searchUrl: string,
  title?: string,
): Promise<{ id: string; isNew: boolean }> {
  const normalizedUrl = searchUrl.trim();
  const platform = detectPlatform(normalizedUrl);
  const query = extractQueryFromUrl(normalizedUrl);

  const existing = await prismaClient.savedSearch.findUnique({
    where: { searchUrl: normalizedUrl },
  });

  if (existing) {
    return { id: existing.id, isNew: false };
  }

  const saved = await prismaClient.savedSearch.create({
    data: {
      title: title || query || "Untitled Search",
      searchUrl: normalizedUrl,
      platform,
      query,
    },
  });

  return { id: saved.id, isNew: true };
}

export async function scrapeAndStoreResults(
  savedSearchId: string,
  onProgress?: (msg: string) => void,
): Promise<{ count: number }> {
  const search = await prismaClient.savedSearch.findUniqueOrThrow({
    where: { id: savedSearchId },
  });

  onProgress?.(`Starting scrape for: ${search.searchUrl}`);

  let items: ScrapedItem[];
  if (search.platform === "OLX") {
    items = await scrapeOlxAllPages(search.searchUrl, (page, total, count) => {
      onProgress?.(`OLX page ${page}/${total} — ${count} items so far`);
    });
  } else {
    items = await scrapeKpAllPages(search.searchUrl, (page, total, count) => {
      onProgress?.(`KP page ${page}/${total} — ${count} items so far`);
    });
  }

  onProgress?.(`Scraping complete: ${items.length} items. Storing…`);

  let upserted = 0;
  for (const item of items) {
    const priceEur =
      item.price != null ? priceToEur(item.price, item.currency) : null;

    const existing = await prismaClient.searchResult.findUnique({
      where: {
        savedSearchId_externalId: {
          savedSearchId,
          externalId: item.externalId,
        },
      },
    });

    const result = await prismaClient.searchResult.upsert({
      where: {
        savedSearchId_externalId: {
          savedSearchId,
          externalId: item.externalId,
        },
      },
      create: {
        savedSearchId,
        externalId: item.externalId,
        platform: search.platform,
        title: item.title,
        price: item.price != null ? toDecimal(item.price) : null,
        currency: item.currency,
        priceEur: priceEur != null ? toDecimal(priceEur) : null,
        condition: item.condition,
        location: item.location,
        imageUrls: item.imageUrls,
        originalUrl: item.originalUrl,
        metadata: (item.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        isActive: true,
        lastSeenAt: new Date(),
      },
      update: {
        title: item.title,
        price: item.price != null ? toDecimal(item.price) : null,
        currency: item.currency,
        priceEur: priceEur != null ? toDecimal(priceEur) : null,
        condition: item.condition ?? undefined,
        location: item.location,
        imageUrls: item.imageUrls,
        originalUrl: item.originalUrl,
        metadata: (item.metadata as Prisma.InputJsonValue) ?? undefined,
        lastSeenAt: new Date(),
        isActive: true,
      },
    });

    if (item.price != null && priceEur != null) {
      const prevPrice = existing?.price != null ? Number(existing.price) : null;
      if (prevPrice === null || prevPrice !== item.price) {
        await prismaClient.priceSnapshot.create({
          data: {
            searchResultId: result.id,
            price: toDecimal(item.price),
            currency: item.currency,
            priceEur: toDecimal(priceEur),
          },
        });
      }
    }

    upserted++;
  }

  // Mark items not seen in this scrape as inactive
  const seenIds = items.map((i) => i.externalId);
  if (seenIds.length > 0) {
    await prismaClient.searchResult.updateMany({
      where: {
        savedSearchId,
        externalId: { notIn: seenIds },
        isActive: true,
      },
      data: { isActive: false },
    });
  }

  await prismaClient.savedSearch.update({
    where: { id: savedSearchId },
    data: {
      lastFetchedAt: new Date(),
      totalResults: upserted,
    },
  });

  onProgress?.(`Done. ${upserted} results stored.`);
  return { count: upserted };
}

export async function refreshAllSavedSearches(): Promise<{
  total: number;
  results: Array<{ searchId: string; url: string; count: number; error?: string }>;
}> {
  const searches = await prismaClient.savedSearch.findMany({
    orderBy: { createdAt: "asc" },
  });

  const results: Array<{ searchId: string; url: string; count: number; error?: string }> = [];

  for (const search of searches) {
    try {
      const { count } = await scrapeAndStoreResults(search.id, (msg) => {
        console.log(`[refresh] ${search.searchUrl}: ${msg}`);
      });
      results.push({ searchId: search.id, url: search.searchUrl, count });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown error";
      console.error(`[refresh] Failed for ${search.searchUrl}:`, message);
      results.push({ searchId: search.id, url: search.searchUrl, count: 0, error: message });
    }
  }

  return { total: searches.length, results };
}
