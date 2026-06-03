import { priceToEur } from "@/lib/currency";
import { getDefaultSellerUrl, kpDatabaseExists, openKpDatabase } from "./db";
import { getInventoryStats } from "./store";
import type { KpListing } from "./types";

export type KpSearchParams = {
  query: string;
  priceFromEur?: number | null;
  priceToEur?: number | null;
  limit?: number;
};

export type KpSearchResult = {
  sellerUrl: string;
  dataAge: string | null;
  inventoryCount: number;
  results: KpListing[];
};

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
  scraped_at: string;
  rank: number;
};

function buildFtsQuery(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .filter((word) => word.length >= 2)
    .map((word) => `"${word.replace(/"/g, '""')}"*`)
    .join(" AND ");
}

function rowToKpListing(row: ListingRow): KpListing {
  let imageUrls: string[] = [];
  try {
    imageUrls = JSON.parse(row.image_urls) as string[];
  } catch {
    imageUrls = [];
  }

  const priceEur =
    row.price != null ? priceToEur(row.price, row.currency) : null;

  return {
    id: row.external_id,
    title: row.title,
    description: row.description,
    price: row.price,
    priceEur,
    currency: row.currency,
    condition: row.condition,
    location: row.location,
    category: row.category,
    postedAt: row.posted_at,
    postedAtSource: row.posted_at_source,
    imageUrls,
    originalUrl: row.original_url,
    sellerUsername: row.seller_username,
    scrapedAt: row.scraped_at,
  };
}

function passesPriceFilter(
  listing: KpListing,
  priceFromEur?: number | null,
  priceToEur?: number | null,
): boolean {
  if (priceFromEur == null && priceToEur == null) return true;
  if (listing.priceEur == null) return false;
  if (priceFromEur != null && listing.priceEur < priceFromEur) return false;
  if (priceToEur != null && listing.priceEur > priceToEur) return false;
  return true;
}

export function searchKpSqlite(params: KpSearchParams): KpSearchResult {
  if (!kpDatabaseExists()) {
    throw new Error(
      "KP SQLite database not found. Run `npm run scrape:kp-seller` first.",
    );
  }

  const db = openKpDatabase();
  const { inventoryCount, dataAge } = getInventoryStats(db);
  const limit = Math.min(Math.max(params.limit ?? 24, 1), 60);
  const ftsQuery = buildFtsQuery(params.query);

  if (!ftsQuery) {
    return {
      sellerUrl: getDefaultSellerUrl(),
      dataAge,
      inventoryCount,
      results: [],
    };
  }

  const rows = db
    .prepare(
      `SELECT l.*, fts.rank
       FROM kp_listings_fts fts
       JOIN kp_listings l ON l.rowid = fts.rowid
       WHERE kp_listings_fts MATCH @query AND l.is_active = 1
       ORDER BY fts.rank, l.price ASC
       LIMIT @limit`,
    )
    .all({ query: ftsQuery, limit: limit * 3 }) as ListingRow[];

  const results = rows
    .map(rowToKpListing)
    .filter((listing) =>
      passesPriceFilter(listing, params.priceFromEur, params.priceToEur),
    )
    .slice(0, limit);

  return {
    sellerUrl: getDefaultSellerUrl(),
    dataAge,
    inventoryCount,
    results,
  };
}
