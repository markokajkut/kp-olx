import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { priceToEur } from "@/lib/currency";
import { searchKpSqlite } from "@/lib/kp-sqlite/search";
import { searchOlxLive } from "@/lib/olx-live-search";
import { analyzeKpListings } from "@/lib/search-analytics";
import type { CompareSearchResponse } from "@/lib/search-types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const searchSchema = z.object({
  query: z.string().trim().min(2).max(120),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  priceFrom: z.coerce.number().int().nonnegative().optional().nullable(),
  priceTo: z.coerce.number().int().positive().optional().nullable(),
  condition: z.enum(["all", "new", "used"]).optional(),
  listingType: z.enum(["all", "sell", "rent", "buy"]).optional(),
  pageCount: z.coerce.number().int().min(1).max(3).optional(),
  itemLimit: z.coerce.number().int().min(6).max(60).optional(),
  hasPriceOnly: z
    .preprocess((value) => {
      if (value == null || value === "") return undefined;
      if (typeof value === "string") return ["1", "true", "yes", "on"].includes(value.toLowerCase());
      return value;
    }, z.boolean().optional()),
});

function paramsFromRequest(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  return {
    query: sp.get("query") ?? sp.get("q") ?? "",
    categoryId: sp.get("categoryId") || sp.get("category_id"),
    priceFrom: sp.get("priceFrom") || sp.get("price_from"),
    priceTo: sp.get("priceTo") || sp.get("price_to"),
    condition: sp.get("condition") ?? undefined,
    listingType: sp.get("listingType") ?? sp.get("listing_type") ?? undefined,
    pageCount: sp.get("pageCount") ?? undefined,
    itemLimit: sp.get("itemLimit") ?? undefined,
    hasPriceOnly: sp.get("hasPriceOnly") ?? undefined,
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function runCompareSearch(input: unknown) {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid search parameters",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const data = parsed.data;
  if (data.priceFrom != null && data.priceTo != null && data.priceFrom > data.priceTo) {
    return NextResponse.json(
      { error: "Minimum price cannot be higher than maximum price" },
      { status: 400 },
    );
  }

  const priceFromEur =
    data.priceFrom != null ? priceToEur(data.priceFrom, "BAM") : null;
  const priceToEurValue =
    data.priceTo != null ? priceToEur(data.priceTo, "BAM") : null;
  const itemLimit = data.itemLimit ?? 24;

  try {
    const [olx, kpResult] = await Promise.all([
      searchOlxLive(data),
      Promise.resolve()
        .then(() =>
          searchKpSqlite({
            query: data.query,
            priceFromEur,
            priceToEur: priceToEurValue,
            limit: itemLimit,
          }),
        )
        .then((kp) => ({
          sellerUrl: kp.sellerUrl,
          dataAge: kp.dataAge,
          inventoryCount: kp.inventoryCount,
          results: kp.results,
          analytics: analyzeKpListings(kp.results),
        }))
        .catch((error: unknown) => ({
          error: error instanceof Error ? error.message : "KP search failed",
        })),
    ]);

    const olxMedianEur = median(
      olx.results
        .map((item) => item.priceEur)
        .filter((price): price is number => price != null),
    );
    const kpMedianEur =
      "analytics" in kpResult
        ? kpResult.analytics.overall.median
        : null;

    const response: CompareSearchResponse = {
      query: data.query,
      fetchedAt: new Date().toISOString(),
      olx,
      kp: kpResult,
      comparison: {
        olxMedianEur,
        kpMedianEur,
        deltaEur:
          olxMedianEur != null && kpMedianEur != null
            ? Math.round((olxMedianEur - kpMedianEur) * 100) / 100
            : null,
      },
    };

    return NextResponse.json(response);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Compare search failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  return runCompareSearch(paramsFromRequest(req));
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  return runCompareSearch(body);
}
