import type Database from "better-sqlite3";
import { openKpDatabase } from "./db";
import type { KpStoredListing } from "./types";

export type KpListingInput = Omit<KpStoredListing, "scrapedAt" | "isActive">;

type ListingRow = {
  external_id: string;
  title: string;
  description: string | null;
  price: number | null;
  currency: "RSD" | "EUR";
  condition: string | null;
  location: string | null;
  category: string | null;
  posted_at: string | null;
  posted_at_source: string | null;
  image_urls: string;
  original_url: string;
  seller_username: string;
  seller_id: string;
  scraped_at: string;
  is_active: number;
};

function rowToListing(row: ListingRow): KpStoredListing {
  let imageUrls: string[] = [];
  try {
    imageUrls = JSON.parse(row.image_urls) as string[];
  } catch {
    imageUrls = [];
  }

  return {
    externalId: row.external_id,
    title: row.title,
    description: row.description,
    price: row.price,
    currency: row.currency,
    condition: row.condition,
    location: row.location,
    category: row.category,
    postedAt: row.posted_at,
    postedAtSource: row.posted_at_source,
    imageUrls,
    originalUrl: row.original_url,
    sellerUsername: row.seller_username,
    sellerId: row.seller_id,
    scrapedAt: row.scraped_at,
    isActive: row.is_active === 1,
  };
}

export function upsertKpListing(db: Database.Database, listing: KpListingInput, scrapedAt: string): void {
  const stmt = db.prepare(`
    INSERT INTO kp_listings (
      external_id, title, description, price, currency, condition, location,
      category, posted_at, posted_at_source,
      image_urls, original_url, seller_username, seller_id, scraped_at, is_active
    ) VALUES (
      @externalId, @title, @description, @price, @currency, @condition, @location,
      @category, @postedAt, @postedAtSource,
      @imageUrls, @originalUrl, @sellerUsername, @sellerId, @scrapedAt, 1
    )
    ON CONFLICT(external_id) DO UPDATE SET
      title = excluded.title,
      description = excluded.description,
      price = excluded.price,
      currency = excluded.currency,
      condition = excluded.condition,
      location = excluded.location,
      category = excluded.category,
      posted_at = excluded.posted_at,
      posted_at_source = excluded.posted_at_source,
      image_urls = excluded.image_urls,
      original_url = excluded.original_url,
      seller_username = excluded.seller_username,
      seller_id = excluded.seller_id,
      scraped_at = excluded.scraped_at,
      is_active = 1
  `);

  stmt.run({
    externalId: listing.externalId,
    title: listing.title,
    description: listing.description,
    price: listing.price,
    currency: listing.currency,
    condition: listing.condition,
    location: listing.location,
    category: listing.category,
    postedAt: listing.postedAt,
    postedAtSource: listing.postedAtSource,
    imageUrls: JSON.stringify(listing.imageUrls),
    originalUrl: listing.originalUrl,
    sellerUsername: listing.sellerUsername,
    sellerId: listing.sellerId,
    scrapedAt,
  });
}

export function markInactiveExcept(db: Database.Database, sellerId: string, activeIds: string[]): number {
  if (activeIds.length === 0) {
    const result = db
      .prepare(`UPDATE kp_listings SET is_active = 0 WHERE seller_id = ? AND is_active = 1`)
      .run(sellerId);
    return result.changes;
  }

  const placeholders = activeIds.map(() => "?").join(", ");
  const result = db
    .prepare(
      `UPDATE kp_listings SET is_active = 0
       WHERE seller_id = ? AND is_active = 1 AND external_id NOT IN (${placeholders})`,
    )
    .run(sellerId, ...activeIds);
  return result.changes;
}

export function startScrapeRun(db: Database.Database, sellerUrl: string): number {
  const startedAt = new Date().toISOString();
  const result = db
    .prepare(`INSERT INTO kp_scrape_runs (seller_url, started_at) VALUES (?, ?)`)
    .run(sellerUrl, startedAt);
  return Number(result.lastInsertRowid);
}

export function finishScrapeRun(
  db: Database.Database,
  runId: number,
  listingsFound: number,
  listingsUpdated: number,
): void {
  db.prepare(
    `UPDATE kp_scrape_runs
     SET finished_at = ?, listings_found = ?, listings_updated = ?
     WHERE id = ?`,
  ).run(new Date().toISOString(), listingsFound, listingsUpdated, runId);
}

export function getInventoryStats(db: Database.Database, sellerId?: string): {
  inventoryCount: number;
  dataAge: string | null;
} {
  const row = sellerId
    ? (db
        .prepare(
          `SELECT COUNT(*) AS count, MAX(scraped_at) AS latest
           FROM kp_listings WHERE is_active = 1 AND seller_id = ?`,
        )
        .get(sellerId) as { count: number; latest: string | null })
    : (db
        .prepare(
          `SELECT COUNT(*) AS count, MAX(scraped_at) AS latest
           FROM kp_listings WHERE is_active = 1`,
        )
        .get() as { count: number; latest: string | null });

  return {
    inventoryCount: row.count,
    dataAge: row.latest,
  };
}

export function getAllActiveIds(db: Database.Database, sellerId: string): string[] {
  const rows = db
    .prepare(`SELECT external_id FROM kp_listings WHERE seller_id = ? AND is_active = 1`)
    .all(sellerId) as Array<{ external_id: string }>;
  return rows.map((r) => r.external_id);
}

export function getListingById(db: Database.Database, externalId: string): KpStoredListing | null {
  const row = db.prepare(`SELECT * FROM kp_listings WHERE external_id = ?`).get(externalId) as
    | ListingRow
    | undefined;
  return row ? rowToListing(row) : null;
}

export function openStoreDatabase(path?: string): Database.Database {
  return openKpDatabase(path);
}
