import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

function createPrismaClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

/**
 * After `prisma generate` + schema changes, Next.js dev can keep an old PrismaClient
 * on `globalThis` that does not expose new models (e.g. `savedSearch` undefined).
 * Recreate the client when delegates are missing.
 */
function hasSavedSearchDelegate(client: PrismaClient): boolean {
  const d = (client as unknown as { savedSearch?: { findMany?: unknown } }).savedSearch;
  return typeof d?.findMany === "function";
}

function getClient(): PrismaClient {
  const existing = globalForPrisma.prisma;
  if (existing && hasSavedSearchDelegate(existing)) return existing;

  const client = createPrismaClient();
  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = client;
  }
  return client;
}

export const prismaClient = getClient();
