import { NextResponse } from "next/server";
import { refreshAllSavedSearches } from "@/lib/saved-search";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST() {
  try {
    const data = await refreshAllSavedSearches();
    return NextResponse.json(data);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Refresh failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
