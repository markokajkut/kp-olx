import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/lib/db";
import { createOrGetSavedSearch, scrapeAndStoreResults } from "@/lib/saved-search";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET() {
  const searches = await prismaClient.savedSearch.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { results: true } },
    },
  });

  return NextResponse.json({ searches });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body?.searchUrl) {
    return NextResponse.json(
      { error: "Missing `searchUrl` in body" },
      { status: 400 },
    );
  }

  const { searchUrl, title } = body as { searchUrl: string; title?: string };

  const { id, isNew } = await createOrGetSavedSearch(searchUrl, title);

  const { count } = await scrapeAndStoreResults(id, (msg) => {
    console.log(`[saved-search] ${msg}`);
  });

  const search = await prismaClient.savedSearch.findUniqueOrThrow({
    where: { id },
    include: { _count: { select: { results: true } } },
  });

  return NextResponse.json({ search, isNew, scraped: count }, { status: isNew ? 201 : 200 });
}
