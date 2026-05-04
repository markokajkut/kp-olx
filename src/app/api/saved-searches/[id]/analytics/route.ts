import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/lib/db";

export const dynamic = "force-dynamic";

type PriceStats = {
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  median: number | null;
  p25: number | null;
  p75: number | null;
  stdDev: number | null;
};

function computeStats(prices: number[]): PriceStats {
  if (prices.length === 0)
    return { count: 0, min: null, max: null, avg: null, median: null, p25: null, p75: null, stdDev: null };

  const sorted = [...prices].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const avg = sum / n;

  const median =
    n % 2 === 1
      ? sorted[Math.floor(n / 2)]
      : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;

  const p25 = sorted[Math.floor(n * 0.25)];
  const p75 = sorted[Math.floor(n * 0.75)];

  const variance = sorted.reduce((acc, v) => acc + (v - avg) ** 2, 0) / n;
  const stdDev = Math.sqrt(variance);

  return {
    count: n,
    min: sorted[0],
    max: sorted[n - 1],
    avg: Math.round(avg * 100) / 100,
    median: Math.round(median * 100) / 100,
    p25: Math.round(p25 * 100) / 100,
    p75: Math.round(p75 * 100) / 100,
    stdDev: Math.round(stdDev * 100) / 100,
  };
}

function buildBuckets(prices: number[], bucketCount = 10): Array<{ min: number; max: number; count: number }> {
  if (prices.length === 0) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  const lo = sorted[0];
  const hi = sorted[sorted.length - 1];
  if (lo === hi) return [{ min: lo, max: hi, count: prices.length }];

  const step = (hi - lo) / bucketCount;
  const buckets: Array<{ min: number; max: number; count: number }> = [];
  for (let i = 0; i < bucketCount; i++) {
    buckets.push({
      min: Math.round((lo + step * i) * 100) / 100,
      max: Math.round((lo + step * (i + 1)) * 100) / 100,
      count: 0,
    });
  }

  for (const p of sorted) {
    let idx = Math.floor((p - lo) / step);
    if (idx >= bucketCount) idx = bucketCount - 1;
    buckets[idx].count++;
  }

  return buckets;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const search = await prismaClient.savedSearch.findUnique({ where: { id } });
  if (!search) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const results = await prismaClient.searchResult.findMany({
    where: { savedSearchId: id, isActive: true },
    select: { platform: true, priceEur: true, price: true, currency: true, location: true },
  });

  const allPricesEur = results
    .filter((r) => r.priceEur != null)
    .map((r) => Number(r.priceEur));

  const olxPricesEur = results
    .filter((r) => r.platform === "OLX" && r.priceEur != null)
    .map((r) => Number(r.priceEur));

  const kpPricesEur = results
    .filter((r) => r.platform === "KP" && r.priceEur != null)
    .map((r) => Number(r.priceEur));

  const locationCounts: Record<string, number> = {};
  for (const r of results) {
    const loc = r.location ?? "Unknown";
    locationCounts[loc] = (locationCounts[loc] ?? 0) + 1;
  }
  const topLocations = Object.entries(locationCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([location, count]) => ({ location, count }));

  const priceTrend = await prismaClient.priceSnapshot.findMany({
    where: { searchResult: { savedSearchId: id } },
    select: { priceEur: true, recordedAt: true },
    orderBy: { recordedAt: "asc" },
  });

  const trendByDay: Record<string, { sum: number; count: number }> = {};
  for (const snap of priceTrend) {
    const day = snap.recordedAt.toISOString().slice(0, 10);
    const entry = trendByDay[day] ?? { sum: 0, count: 0 };
    entry.sum += Number(snap.priceEur);
    entry.count++;
    trendByDay[day] = entry;
  }
  const dailyAvgPriceEur = Object.entries(trendByDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      avgPriceEur: Math.round((v.sum / v.count) * 100) / 100,
      count: v.count,
    }));

  return NextResponse.json({
    savedSearchId: id,
    platform: search.platform,
    query: search.query,
    totalActive: results.length,
    overall: computeStats(allPricesEur),
    byPlatform: {
      OLX: computeStats(olxPricesEur),
      KP: computeStats(kpPricesEur),
    },
    distribution: buildBuckets(allPricesEur, 12),
    topLocations,
    dailyAvgPriceEur,
  });
}
