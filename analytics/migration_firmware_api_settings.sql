-- D1 Migration: Settings for Firmware API (auto_approve, email_enabled)
-- Run with: wrangler d1 execute fpvgate-analytics-db --remote --file=analytics/migration_firmware_api_settings.sql

CREATE TABLE IF NOT EXISTS firmware_api_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
