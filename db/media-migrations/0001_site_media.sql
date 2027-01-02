-- Media DB Migration 0001: Dedicated Binary BLOB Storage for Compressed HD Site Media
-- Keeps all compressed WebP/JPEG image bytes isolated from the main financial/contract DB.

CREATE TABLE IF NOT EXISTS site_media (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  uploaded_by_name TEXT,
  category TEXT NOT NULL CHECK (
    category IN ('site_cover', 'daily_progress', 'delivery_challan', 'expense_bill')
  ),
  entity_id TEXT,
  caption TEXT,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 500000),
  width INTEGER,
  height INTEGER,
  data_blob BLOB NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_media_lookup
  ON site_media(tenant_id, project_id, category, created_at DESC);
