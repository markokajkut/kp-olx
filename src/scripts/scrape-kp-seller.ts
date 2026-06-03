#!/usr/bin/env tsx
/**
 * Scrape all listings from a KP seller corpus page and store in SQLite.
 *
 * Usage:
 *   npm run scrape:kp-seller
 *   npm run scrape:kp-seller -- --seller-url "https://www.kupujemprodajem.com/aleksandar-ns/svi-oglasi/470651/1"
 *   npm run scrape:kp-seller -- --skip-details
 *   npm run scrape:kp-seller -- --concurrency 4
 */

import type { BrowserContext } from "playwright";
import { parseKpDetailHtml } from "@/scrapers/kp/detail-page";
import { scrapeSellerCorpusPages } from "@/scrapers/kp/seller-corpus";
import { extractCategoryFromKpUrl, KP_DEFAULT_UA } from "@/scrapers/kp/parse";
import type { ScrapedItem } from "@/scrapers/types";
import { closeKpDatabase, getDefaultSellerUrl, getKpSqlitePath } from "@/lib/kp-sqlite/db";
import {
  finishScrapeRun,
  markInactiveExcept,
  openStoreDatabase,
  startScrapeRun,
  upsertKpListing,
  type KpListingInput,
} from "@/lib/kp-sqlite/store";

type Args = {
  sellerUrl: string;
  sqlitePath: string;
  concurrency: number;
  skipDetails: boolean;
  delayMs: number;
};

function parseArgs(argv: string[]): Args {
  const defaults: Args = {
    sellerUrl: getDefaultSellerUrl(),
    sqlitePath: getKpSqlitePath(),
    concurrency: 4,
    skipDetails: false,
    delayMs: 300,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i];
    switch (arg) {
      case "--seller-url":
        defaults.sellerUrl = next();
        break;
      case "--sqlite":
        defaults.sqlitePath = next();
        break;
      case "--concurrency":
        defaults.concurrency = Math.max(1, Number.parseInt(next(), 10));
        break;
      case "--skip-details":
        defaults.skipDetails = true;
        break;
      case "--delay-ms":
        defaults.delayMs = Math.max(0, Number.parseInt(next(), 10));
        break;
    }
  }

  return defaults;
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => runWorker()));
  return results;
}

async function fetchDetail(
  ctx: BrowserContext,
  item: ScrapedItem,
  delayMs: number,
): Promise<KpListingInput> {
  const page = await ctx.newPage();
  try {
    await page.goto(item.originalUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForSelector("[class*='adInfoBox']", { timeout: 15_000 }).catch(() => {});
    await page.waitForSelector("[class*='descriptionHolder']", { timeout: 10_000 }).catch(() => {});
    await sleep(delayMs);
    const detail = parseKpDetailHtml(await page.content(), item.originalUrl);

    return {
      externalId: item.externalId,
      title: detail?.title ?? item.title,
      description: detail?.description ?? null,
      price: detail?.price ?? item.price,
      currency: (detail?.currency ?? item.currency) === "EUR" ? "EUR" : "RSD",
      condition: detail?.condition ?? item.condition,
      location: detail?.location ?? item.location,
      category: detail?.category ?? extractCategoryFromKpUrl(item.originalUrl),
      postedAt: detail?.postedAt ?? null,
      postedAtSource: detail?.postedAtSource ?? null,
      imageUrls: detail?.imageUrls.length ? detail.imageUrls : item.imageUrls,
      originalUrl: detail?.originalUrl ?? item.originalUrl,
      sellerUsername: "",
      sellerId: "",
    };
  } finally {
    await page.close().catch(() => {});
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  console.log(`Seller URL: ${args.sellerUrl}`);
  console.log(`SQLite: ${args.sqlitePath}`);
  console.log(`Details: ${args.skipDetails ? "skip" : "fetch"}`);

  const corpus = await scrapeSellerCorpusPages(args.sellerUrl, (page, total, count) => {
    console.log(`Corpus page ${page}/${total} — ${count} listings`);
  });

  const sellerUsername = corpus.seller.username;
  const sellerId = corpus.seller.sellerId;
  console.log(`Found ${corpus.items.length} listings for ${sellerUsername} (${sellerId})`);

  let enriched: KpListingInput[] = corpus.items.map((item) => ({
    externalId: item.externalId,
    title: item.title,
    description: null,
    price: item.price,
    currency: item.currency === "EUR" ? "EUR" : "RSD",
    condition: item.condition,
    location: item.location,
    category: extractCategoryFromKpUrl(item.originalUrl),
    postedAt: null,
    postedAtSource: null,
    imageUrls: item.imageUrls,
    originalUrl: item.originalUrl,
    sellerUsername,
    sellerId,
  }));

  if (!args.skipDetails && corpus.items.length > 0) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    try {
      const ctx = await browser.newContext({
        userAgent: KP_DEFAULT_UA,
        locale: "sr-RS",
        extraHTTPHeaders: { "Accept-Language": "sr-RS,sr;q=0.9,en;q=0.8" },
      });

      let done = 0;
      enriched = await runWithConcurrency(corpus.items, args.concurrency, async (item) => {
        const result = await fetchDetail(ctx, item, args.delayMs);
        done++;
        if (done % 10 === 0 || done === corpus.items.length) {
          console.log(`Details ${done}/${corpus.items.length}`);
        }
        return {
          ...result,
          sellerUsername,
          sellerId,
        };
      });

      await ctx.close();
    } finally {
      await browser.close();
    }
  }

  const db = openStoreDatabase(args.sqlitePath);
  const runId = startScrapeRun(db, args.sellerUrl);
  const scrapedAt = new Date().toISOString();
  const activeIds: string[] = [];

  for (const listing of enriched) {
    upsertKpListing(db, listing, scrapedAt);
    activeIds.push(listing.externalId);
  }

  const deactivated = markInactiveExcept(db, sellerId, activeIds);
  finishScrapeRun(db, runId, corpus.items.length, enriched.length);

  console.log(`Stored ${enriched.length} listings (${deactivated} marked inactive)`);
  closeKpDatabase();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
