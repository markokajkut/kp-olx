import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const sp = req.nextUrl.searchParams;
  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(sp.get("limit") ?? "50", 10) || 50));
  const sort = sp.get("sort") ?? "priceEur";
  const order = sp.get("order") === "desc" ? "desc" : "asc";
  const activeOnly = sp.get("active") !== "false";

  const where = {
    savedSearchId: id,
    ...(activeOnly ? { isActive: true } : {}),
  };

  const [results, total] = await Promise.all([
    prismaClient.searchResult.findMany({
      where,
      orderBy: sort === "title" ? { title: order } : sort === "lastSeenAt" ? { lastSeenAt: order } : { priceEur: order },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prismaClient.searchResult.count({ where }),
  ]);

  return NextResponse.json({
    results: results.map((r) => ({
      ...r,
      price: r.price != null ? Number(r.price) : null,
      priceEur: r.priceEur != null ? Number(r.priceEur) : null,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  });
}
