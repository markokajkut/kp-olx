import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const search = await prismaClient.savedSearch.findUnique({
    where: { id },
  });

  if (!search) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ search });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  await prismaClient.savedSearch.delete({ where: { id } }).catch(() => null);

  return NextResponse.json({ deleted: true });
}
