-- D1 Migration: Add archived_at column to firmware_api_keys
-- Run with: wrangler d1 execute fpvgate-analytics-db --remote --file=analytics/migration_firmware_api_keys_archive.sql

ALTER TABLE firmware_api_keys ADD COLUMN archived_at TEXT;
