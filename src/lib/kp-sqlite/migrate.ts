import type Database from "better-sqlite3";

const COLUMN_MIGRATIONS: Array<{ name: string; ddl: string }> = [
  { name: "category", ddl: "ALTER TABLE kp_listings ADD COLUMN category TEXT" },
  { name: "posted_at", ddl: "ALTER TABLE kp_listings ADD COLUMN posted_at TEXT" },
  { name: "posted_at_source", ddl: "ALTER TABLE kp_listings ADD COLUMN posted_at_source TEXT" },
];

export function migrateKpSchema(db: Database.Database): void {
  const existing = new Set(
    (db.prepare("PRAGMA table_info(kp_listings)").all() as Array<{ name: string }>).map(
      (row) => row.name,
    ),
  );

  for (const migration of COLUMN_MIGRATIONS) {
    if (!existing.has(migration.name)) {
      db.exec(migration.ddl);
    }
  }
}
