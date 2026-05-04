import { NextRequest, NextResponse } from "next/server";
import { scrapeAndStoreResults } from "@/lib/saved-search";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  try {
    const { count } = await scrapeAndStoreResults(id, (msg) => {
      console.log(`[refresh] ${msg}`);
    });
    return NextResponse.json({ refreshed: true, count });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Refresh failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
