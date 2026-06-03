import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchOlxLive } from "@/lib/olx-live-search";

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

async function runSearch(input: unknown) {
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

  try {
    const result = await searchOlxLive(data);
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "OLX search failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  return runSearch(paramsFromRequest(req));
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  return runSearch(body);
}
