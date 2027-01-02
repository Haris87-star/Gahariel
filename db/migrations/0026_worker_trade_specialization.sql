-- 0026_worker_trade_specialization.sql
-- Adds optional construction craft / trade specialization fields to invitations and ensures
-- every auto-linked worker row indexes cleanly by tenant + linked_user_id.
-- Note: workers.trade_code, workers.custom_trade_label, workers.custom_trade_label_kn, and
-- workers.secondary_trades_json already exist from 0019_phase11_worker_trades_completeness.sql.

PRAGMA foreign_keys = ON;

ALTER TABLE invitations ADD COLUMN trade_code TEXT;
ALTER TABLE invitations ADD COLUMN trade_custom_label TEXT;

UPDATE workers
SET trade_code = trade_type
WHERE trade_code IS NULL;

CREATE INDEX IF NOT EXISTS idx_workers_tenant_linked_user
  ON workers(tenant_id, linked_user_id, status);
