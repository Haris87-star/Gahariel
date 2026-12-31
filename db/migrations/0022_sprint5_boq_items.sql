-- 0022_sprint5_boq_items.sql
-- Sprint 5: first-class BOQ line items bound to an immutable contract version.
-- Items are append-only per version: corrections create a new contract
-- version (superseding via ScopeLock), never destructive UPDATE/DELETE.
-- All money stays integer paise; quantities use milli-units; tax uses bps.

CREATE TABLE IF NOT EXISTS contract_boq_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL,
  contract_version_id TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  description_kn TEXT,
  unit TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli >= 0),
  unit_rate_paise INTEGER NOT NULL CHECK (unit_rate_paise >= 0),
  tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0 AND tax_bps <= 10000),
  line_subtotal_paise INTEGER NOT NULL CHECK (line_subtotal_paise >= 0),
  line_tax_paise INTEGER NOT NULL CHECK (line_tax_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'quotation_snapshot', 'change_request')),
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES contracts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, contract_version_id) REFERENCES contract_versions(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cboq_version
  ON contract_boq_items(tenant_id, contract_version_id, sort_order);

-- Append-only guards: BOQ rows for a locked contract version never mutate.
CREATE TRIGGER IF NOT EXISTS trg_contract_boq_items_no_update
BEFORE UPDATE ON contract_boq_items
BEGIN
  SELECT RAISE(ABORT, 'contract_boq_items are append-only; create a new contract version instead.');
END;

CREATE TRIGGER IF NOT EXISTS trg_contract_boq_items_no_delete
BEFORE DELETE ON contract_boq_items
BEGIN
  SELECT RAISE(ABORT, 'contract_boq_items are append-only; create a new contract version instead.');
END;
