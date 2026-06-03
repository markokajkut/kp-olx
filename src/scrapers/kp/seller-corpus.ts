import {
  KP_DEFAULT_UA,
  parseKpListHtml,
  parseSellerCorpusUrl,
  sellerCorpusPageUrl,
  type ParsedSellerUrl,
} from "./parse";
import type { ScrapedItem } from "../types";
import type { Page } from "playwright";

export type SellerCorpusResult = {
  items: ScrapedItem[];
  seller: ParsedSellerUrl;
  totalPages: number;
};

async function navigateSellerPage(page: Page, seller: ParsedSellerUrl, pageNo: number): Promise<void> {
  if (pageNo === 1) {
    await page.goto(sellerCorpusPageUrl(seller, 1), { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(2000);
    return;
  }

  const pathSegment = `/svi-oglasi/${seller.sellerId}/${pageNo}`;
  const link = page.locator(`a[href*="${pathSegment}"]`).first();
  await link.scrollIntoViewIfNeeded().catch(() => {});
  await link.click({ timeout: 20_000 });
  await page
    .waitForURL(
      (url) =>
        url.searchParams.get("page") === String(pageNo) &&
        url.pathname.includes(pathSegment),
      { timeout: 20_000 },
    )
    .catch(() => {});
  await page.waitForTimeout(2000);
}

export async function scrapeSellerCorpusPages(
  sellerUrl: string,
  onProgress?: (page: number, total: number, count: number) => void,
): Promise<SellerCorpusResult> {
  const seller = parseSellerCorpusUrl(sellerUrl);
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const all: ScrapedItem[] = [];
  const globalSeen = new Set<string>();
  let totalPages = 1;
  let prevPageIds: string[] | null = null;

  try {
    const ctx = await browser.newContext({
      userAgent: KP_DEFAULT_UA,
      locale: "sr-RS",
      extraHTTPHeaders: { "Accept-Language": "sr-RS,sr;q=0.9,en;q=0.8" },
    });
    const page = await ctx.newPage();

    for (let pageNo = 1; pageNo <= 200; pageNo++) {
      await navigateSellerPage(page, seller, pageNo);

      const parsed = parseKpListHtml(await page.content(), { sellerId: seller.sellerId });
      if (pageNo === 1) {
        totalPages = Math.max(parsed.lastPage, 1);
      }

      const pageIds: string[] = [];
      for (const item of parsed.items) {
        pageIds.push(item.externalId);
        if (!globalSeen.has(item.externalId)) {
          globalSeen.add(item.externalId);
          all.push(item);
        }
      }

      onProgress?.(pageNo, totalPages, all.length);

      if (parsed.items.length === 0) break;
      if (prevPageIds && pageIds.join(",") === prevPageIds.join(",")) break;
      prevPageIds = pageIds;

      if (pageNo >= totalPages) break;
    }

    await ctx.close();
  } finally {
    await browser.close();
  }

  return { items: all, seller, totalPages };
}

export { parseSellerCorpusUrl, sellerCorpusPageUrl };
