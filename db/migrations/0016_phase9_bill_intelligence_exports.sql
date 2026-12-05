-- Migration 0016: MaterialPulse Bill Intelligence, Saturday Archive Extensions & Universal Document Export Audit
-- Strictly additive & rollback-compatible; preserves all Phase 0-9 data.

-- 1. Extend supplier_purchases with bill intelligence & pathway provenance
ALTER TABLE supplier_purchases ADD COLUMN recording_pathway TEXT NOT NULL DEFAULT 'manual'
  CHECK (recording_pathway IN ('manual', 'contractor_voice', 'shopkeeper_assisted_voice', 'future_bill_scan'));
ALTER TABLE supplier_purchases ADD COLUMN bill_number TEXT;
ALTER TABLE supplier_purchases ADD COLUMN discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0);
ALTER TABLE supplier_purchases ADD COLUMN transport_paise INTEGER NOT NULL DEFAULT 0 CHECK (transport_paise >= 0);
ALTER TABLE supplier_purchases ADD COLUMN tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0);
ALTER TABLE supplier_purchases ADD COLUMN is_total_only_breakdown INTEGER NOT NULL DEFAULT 0 CHECK (is_total_only_breakdown IN (0, 1));
ALTER TABLE supplier_purchases ADD COLUMN bill_content_sha256 TEXT;
ALTER TABLE supplier_purchases ADD COLUMN bill_media_asset_id TEXT;
ALTER TABLE supplier_purchases ADD COLUMN shopkeeper_consent_recorded INTEGER NOT NULL DEFAULT 0 CHECK (shopkeeper_consent_recorded IN (0, 1));

CREATE INDEX IF NOT EXISTS idx_supplier_purchases_bill_dup
  ON supplier_purchases (tenant_id, supplier_id, purchase_date, total_amount_paise);

-- 2. Detailed Line Items for Printed/Voice/Manual Purchases (optional when total-only)
CREATE TABLE IF NOT EXISTS supplier_purchase_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  purchase_id TEXT NOT NULL REFERENCES supplier_purchases(id) ON DELETE CASCADE,
  material_name TEXT NOT NULL,
  material_name_norm TEXT NOT NULL,
  specification TEXT,
  unit TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit_rate_paise INTEGER NOT NULL CHECK (unit_rate_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sup_pur_items_purchase
  ON supplier_purchase_items (tenant_id, purchase_id);

-- 3. Historical Compatible Material Price Ledger (never invents market prices)
CREATE TABLE IF NOT EXISTS material_price_history (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL REFERENCES supplier_purchases(id) ON DELETE CASCADE,
  material_name_norm TEXT NOT NULL,
  specification_norm TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL,
  unit_rate_paise INTEGER NOT NULL CHECK (unit_rate_paise >= 0),
  recorded_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mat_price_hist_lookup
  ON material_price_history (tenant_id, material_name_norm, unit, recorded_date DESC);

-- 4. Auditable Universal Document & Data Freedom Export History
CREATE TABLE IF NOT EXISTS document_export_audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  export_category TEXT NOT NULL,
  export_format TEXT NOT NULL CHECK (export_format IN ('json', 'csv', 'xlsx', 'zip', 'print_html')),
  period_kind TEXT NOT NULL,
  filters_json TEXT NOT NULL DEFAULT '{}',
  record_count INTEGER NOT NULL DEFAULT 0,
  byte_size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doc_export_audit_tenant
  ON document_export_audit_logs (tenant_id, created_at DESC);
