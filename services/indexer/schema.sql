CREATE TABLE IF NOT EXISTS vault_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  ledger INTEGER NOT NULL,
  total_assets_usd REAL NOT NULL,
  idle_assets_usd REAL NOT NULL,
  share_price REAL NOT NULL,
  high_water_mark REAL NOT NULL,
  blended_apy_bps INTEGER NOT NULL,
  paused INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_vault_snapshots_ts ON vault_snapshots (ts DESC);

CREATE TABLE IF NOT EXISTS venue_tvl_cache (
  protocol_tag TEXT PRIMARY KEY,
  pool_tvl_usd REAL NOT NULL,
  apy_bps INTEGER NOT NULL,
  source TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vault_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  ledger INTEGER NOT NULL,
  ts TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  summary TEXT NOT NULL,
  actor TEXT,
  amount_usd REAL
);

CREATE INDEX IF NOT EXISTS idx_vault_events_ledger ON vault_events (ledger DESC);

CREATE TABLE IF NOT EXISTS spent_proofs (
  tx_hash TEXT PRIMARY KEY
);
