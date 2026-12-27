import { DatabaseSync } from 'node:sqlite';

const MIGRATION = `
CREATE TABLE licenses (
  id TEXT PRIMARY KEY,
  key_hash TEXT UNIQUE,
  key_version INTEGER NOT NULL DEFAULT 1 CHECK (key_version >= 1),
  kind TEXT NOT NULL CHECK(kind IN ('paid','trial')),
  status TEXT NOT NULL CHECK(status IN ('active','review','revoked')),
  device_limit INTEGER NOT NULL CHECK(device_limit BETWEEN 1 AND 20),
  created_at INTEGER NOT NULL,
  expires_at INTEGER
) STRICT;
CREATE TABLE activations (
  id TEXT PRIMARY KEY,
  license_id TEXT NOT NULL REFERENCES licenses(id),
  device_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  deactivated_at INTEGER
) STRICT;
CREATE UNIQUE INDEX active_device ON activations(license_id,device_id) WHERE active=1;
CREATE INDEX activation_seats ON activations(license_id,active);
CREATE TABLE trials (
  device_id TEXT PRIMARY KEY,
  license_id TEXT NOT NULL UNIQUE REFERENCES licenses(id)
) STRICT;
CREATE TABLE purchase_claims (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  order_id TEXT UNIQUE,
  license_id TEXT UNIQUE REFERENCES licenses(id)
) STRICT;
CREATE TABLE orders (
  order_id TEXT PRIMARY KEY,
  store_id INTEGER NOT NULL,
  variant_id INTEGER NOT NULL,
  mode INTEGER NOT NULL CHECK(mode IN (0,1)),
  status TEXT NOT NULL CHECK(status IN ('paid','review','refunded')),
  customer_id TEXT NOT NULL,
  claim_id TEXT UNIQUE REFERENCES purchase_claims(id),
  license_id TEXT UNIQUE REFERENCES licenses(id),
  updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE webhook_events (
  digest TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  processed_at INTEGER NOT NULL
) STRICT;
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  action TEXT NOT NULL,
  license_id TEXT,
  activation_id TEXT,
  order_id TEXT,
  detail TEXT
) STRICT;
CREATE TABLE rate_limits (
  scope TEXT NOT NULL,
  bucket TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(scope,bucket,window)
) STRICT;
CREATE INDEX rate_limit_expiry ON rate_limits(window);
PRAGMA user_version = 1;
`;

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF;');
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    transaction(db, () => {
      const { user_version } = db.prepare('PRAGMA user_version').get();
      if (user_version === 0) db.exec(MIGRATION);
      else if (user_version !== 1) throw new Error('Unsupported licensing database version');
    });
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
