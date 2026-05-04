import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/lib/db";

export const dynamic = "force-dynamic";

function computeStats(prices: number[]) {
  if (prices.length === 0)
    return { count: 0, min: null, max: null, avg: null, median: null };
  const sorted = [...prices].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const avg = sum / n;
  const median =
    n % 2 === 1
      ? sorted[Math.floor(n / 2)]
      : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  return {
    count: n,
    min: Math.round(sorted[0] * 100) / 100,
    max: Math.round(sorted[n - 1] * 100) / 100,
    avg: Math.round(avg * 100) / 100,
    median: Math.round(median * 100) / 100,
  };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ids = sp.get("ids")?.split(",").filter(Boolean) ?? [];

  if (ids.length < 1) {
    return NextResponse.json(
      { error: "Provide `ids` as comma-separated saved search IDs" },
      { status: 400 },
    );
  }

  const searches = await prismaClient.savedSearch.findMany({
    where: { id: { in: ids } },
    include: {
      results: {
        where: { isActive: true, priceEur: { not: null } },
        select: { platform: true, priceEur: true },
      },
    },
  });

  const comparison = searches.map((s) => {
    const prices = s.results.map((r) => Number(r.priceEur));
    return {
      id: s.id,
      title: s.title,
      platform: s.platform,
      searchUrl: s.searchUrl,
      stats: computeStats(prices),
    };
  });

  return NextResponse.json({ comparison });
}
