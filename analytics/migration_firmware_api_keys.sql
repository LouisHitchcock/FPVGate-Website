-- D1 Migration: Developer API keys for the Firmware API (api.fpvgate.xyz)
-- Run with: wrangler d1 execute fpvgate-analytics-db --remote --file=analytics/migration_firmware_api_keys.sql

CREATE TABLE IF NOT EXISTS firmware_api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  src TEXT NOT NULL UNIQUE,
  project_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  project_url TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  key_hash TEXT,
  key_prefix TEXT,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  revoked_at TEXT,
  last_used_at TEXT,
  request_ip_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_firmware_api_keys_status ON firmware_api_keys(status);
CREATE INDEX IF NOT EXISTS idx_firmware_api_keys_hash ON firmware_api_keys(key_hash);
