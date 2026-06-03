import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { KP_SQLITE_SCHEMA } from "./schema";
import { migrateKpSchema } from "./migrate";

const DEFAULT_PATH = "data/kp.sqlite";

let dbInstance: Database.Database | null = null;
let dbPathUsed: string | null = null;

export function getKpSqlitePath(): string {
  const raw = process.env.KP_SQLITE_PATH?.trim();
  return resolve(process.cwd(), raw || DEFAULT_PATH);
}

export function getDefaultSellerUrl(): string {
  return (
    process.env.KP_SELLER_URL?.trim() ||
    "https://www.kupujemprodajem.com/aleksandar-ns/svi-oglasi/470651/1?currency=eur&type=sell"
  );
}

export function kpDatabaseExists(): boolean {
  return existsSync(getKpSqlitePath());
}

export function openKpDatabase(path?: string): Database.Database {
  const resolved = resolve(process.cwd(), path ?? getKpSqlitePath());
  if (dbInstance && dbPathUsed === resolved) {
    return dbInstance;
  }

  mkdirSync(dirname(resolved), { recursive: true });
  const db = new Database(resolved);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(KP_SQLITE_SCHEMA);
  migrateKpSchema(db);

  dbInstance = db;
  dbPathUsed = resolved;
  return db;
}

export function closeKpDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    dbPathUsed = null;
  }
}
