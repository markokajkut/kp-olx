export const KP_SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS kp_listings (
  external_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  price REAL,
  currency TEXT CHECK(currency IN ('RSD', 'EUR')),
  condition TEXT,
  location TEXT,
  category TEXT,
  posted_at TEXT,
  posted_at_source TEXT,
  image_urls TEXT,
  original_url TEXT NOT NULL,
  seller_username TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  scraped_at TEXT NOT NULL,
  is_active INTEGER DEFAULT 1
);

CREATE VIRTUAL TABLE IF NOT EXISTS kp_listings_fts USING fts5(
  title,
  description,
  content='kp_listings',
  content_rowid='rowid',
  tokenize='unicode61'
);

CREATE TABLE IF NOT EXISTS kp_scrape_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_url TEXT,
  started_at TEXT,
  finished_at TEXT,
  listings_found INTEGER,
  listings_updated INTEGER
);

CREATE TRIGGER IF NOT EXISTS kp_listings_ai AFTER INSERT ON kp_listings BEGIN
  INSERT INTO kp_listings_fts(rowid, title, description)
  VALUES (new.rowid, new.title, COALESCE(new.description, ''));
END;

CREATE TRIGGER IF NOT EXISTS kp_listings_ad AFTER DELETE ON kp_listings BEGIN
  INSERT INTO kp_listings_fts(kp_listings_fts, rowid, title, description)
  VALUES ('delete', old.rowid, old.title, COALESCE(old.description, ''));
END;

CREATE TRIGGER IF NOT EXISTS kp_listings_au AFTER UPDATE ON kp_listings BEGIN
  INSERT INTO kp_listings_fts(kp_listings_fts, rowid, title, description)
  VALUES ('delete', old.rowid, old.title, COALESCE(old.description, ''));
  INSERT INTO kp_listings_fts(rowid, title, description)
  VALUES (new.rowid, new.title, COALESCE(new.description, ''));
END;
`;
