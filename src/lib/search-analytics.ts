import type { KpListing } from "@/lib/kp-sqlite/types";
import type {
  GroupStat,
  KpAnalytics,
  OlxLiveAnalytics,
  OlxLiveListing,
  PriceBucket,
  PriceStats,
} from "@/lib/search-types";

export type {
  GroupStat,
  KpAnalytics,
  OlxLiveAnalytics,
  PriceBucket,
  PriceStats,
} from "@/lib/search-types";

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function statsFor(prices: number[]): PriceStats {
  if (prices.length === 0) {
    return { count: 0, min: null, max: null, avg: null, median: null, p25: null, p75: null };
  }

  const sorted = [...prices].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, value) => acc + value, 0);
  const quantile = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))];

  return {
    count: sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    avg: roundMoney(sum / sorted.length),
    median: roundMoney(quantile(0.5)),
    p25: roundMoney(quantile(0.25)),
    p75: roundMoney(quantile(0.75)),
  };
}

function groupStatsGeneric<T>(
  items: T[],
  keyFor: (item: T) => string | null,
  priceFor: (item: T) => number | null,
): GroupStat[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFor(item) ?? "Unknown";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  return [...groups.entries()]
    .map(([label, group]) => {
      const prices = group
        .map(priceFor)
        .filter((price): price is number => price != null);
      const stats = statsFor(prices);
      return {
        label,
        count: group.length,
        share: roundMoney((group.length / Math.max(1, items.length)) * 100),
        minPrice: stats.min,
        maxPrice: stats.max,
        medianPrice: stats.median,
        avgPrice: stats.avg,
      };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 12);
}

export function priceBuckets(prices: number[], bucketCount = 8): PriceBucket[] {
  if (prices.length === 0) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (min === max) return [{ min, max, count: sorted.length }];

  const step = (max - min) / bucketCount;
  const buckets = Array.from({ length: bucketCount }, (_, index) => ({
    min: roundMoney(min + step * index),
    max: roundMoney(index === bucketCount - 1 ? max : min + step * (index + 1)),
    count: 0,
  }));

  for (const price of sorted) {
    const index = Math.min(bucketCount - 1, Math.floor((price - min) / step));
    buckets[index].count++;
  }

  return buckets;
}

function formatKm(value: number | null): string {
  if (value == null) return "n/a";
  return `${Math.round(value).toLocaleString("bs-BA")} KM`;
}

function formatEur(value: number | null): string {
  if (value == null) return "n/a";
  return `${Math.round(value).toLocaleString("de-DE")} EUR`;
}

function buildOlxSignals(
  items: OlxLiveListing[],
  overall: PriceStats,
  locations: GroupStat[],
  sellers: GroupStat[],
): string[] {
  const signals: string[] = [];
  if (overall.median != null && overall.p25 != null) {
    signals.push(
      `Median asking price is ${formatKm(overall.median)}; listings at or below ${formatKm(overall.p25)} are the lower-price quartile.`,
    );
  }
  if (overall.min != null && overall.max != null && overall.min > 0) {
    const spread = overall.max / overall.min;
    signals.push(
      spread >= 3
        ? `Price spread is wide (${spread.toFixed(1)}x from low to high).`
        : `Price spread is compact (${spread.toFixed(1)}x from low to high).`,
    );
  }
  if (locations[0]) {
    signals.push(
      `${locations[0].label} has the largest visible supply with ${locations[0].count} of ${items.length} listings.`,
    );
  }
  const shopCount = sellers
    .filter((seller) => /shop|trader/i.test(seller.label))
    .reduce((sum, seller) => sum + seller.count, 0);
  if (shopCount > 0) {
    signals.push(
      `${Math.round((shopCount / Math.max(1, items.length)) * 100)}% of listings look commercial.`,
    );
  }
  const unpriced = items.filter((item) => item.priceBam == null).length;
  if (unpriced > 0) {
    signals.push(`${unpriced} listing${unpriced === 1 ? "" : "s"} have no visible price.`);
  }
  return signals.slice(0, 5);
}

function buildKpSignals(items: KpListing[], overall: PriceStats, locations: GroupStat[]): string[] {
  const signals: string[] = [];
  if (overall.median != null && overall.p25 != null) {
    signals.push(
      `Median price is ${formatEur(overall.median)}; lower quartile starts at ${formatEur(overall.p25)}.`,
    );
  }
  if (locations[0]) {
    signals.push(`${locations[0].label} has ${locations[0].count} matching listings.`);
  }
  const unpriced = items.filter((item) => item.priceEur == null).length;
  if (unpriced > 0) {
    signals.push(`${unpriced} listing${unpriced === 1 ? "" : "s"} have no visible price.`);
  }
  signals.push("Results come from pre-scraped aleksandar-ns seller inventory.");
  return signals.slice(0, 5);
}

export function analyzeOlxListings(items: OlxLiveListing[]): OlxLiveAnalytics {
  const pricedItems = items.filter((item) => item.priceBam != null);
  const prices = pricedItems.map((item) => item.priceBam as number);
  const overall = statsFor(prices);
  const locationStats = groupStatsGeneric(items, (item) => item.location, (item) => item.priceBam);
  const conditionStats = groupStatsGeneric(
    items,
    (item) =>
      item.condition === "NEW" ? "New" : item.condition === "USED" ? "Used" : "Unknown",
    (item) => item.priceBam,
  );
  const sellerStats = groupStatsGeneric(
    items,
    (item) => item.sellerType ?? (item.isShop ? "OLX shop" : "Private or unknown"),
    (item) => item.priceBam,
  );
  const categoryStats = groupStatsGeneric(
    items,
    (item) => item.categoryPath?.split(" / ").slice(-1)[0] ?? item.categoryPath,
    (item) => item.priceBam,
  );

  return {
    total: items.length,
    priced: pricedItems.length,
    unpriced: items.length - pricedItems.length,
    overall,
    locationStats,
    conditionStats,
    sellerStats,
    categoryStats,
    priceBuckets: priceBuckets(prices),
    lowPriceListings: [...pricedItems]
      .sort((a, b) => (a.priceBam ?? 0) - (b.priceBam ?? 0))
      .slice(0, 5),
    highPriceListings: [...pricedItems]
      .sort((a, b) => (b.priceBam ?? 0) - (a.priceBam ?? 0))
      .slice(0, 5),
    signals: buildOlxSignals(items, overall, locationStats, sellerStats),
  };
}

export function analyzeKpListings(items: KpListing[]): KpAnalytics {
  const pricedItems = items.filter((item) => item.priceEur != null);
  const prices = pricedItems.map((item) => item.priceEur as number);
  const overall = statsFor(prices);
  const locationStats = groupStatsGeneric(items, (item) => item.location, (item) => item.priceEur);
  const conditionStats = groupStatsGeneric(items, (item) => item.condition, (item) => item.priceEur);

  return {
    total: items.length,
    priced: pricedItems.length,
    unpriced: items.length - pricedItems.length,
    overall,
    locationStats,
    conditionStats,
    priceBuckets: priceBuckets(prices),
    lowPriceListings: [...pricedItems]
      .sort((a, b) => (a.priceEur ?? 0) - (b.priceEur ?? 0))
      .slice(0, 5),
    highPriceListings: [...pricedItems]
      .sort((a, b) => (b.priceEur ?? 0) - (a.priceEur ?? 0))
      .slice(0, 5),
    signals: buildKpSignals(items, overall, locationStats),
  };
}
