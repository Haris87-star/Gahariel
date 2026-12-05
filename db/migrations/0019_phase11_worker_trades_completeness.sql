-- Phase 11 Release Preparation: Complete Construction Trade Catalogue & Multi-Skill Support
-- Strictly additive migration preserving all existing workers, historical rates, attendance, wages, and settlements.

ALTER TABLE workers ADD COLUMN trade_code TEXT;
ALTER TABLE workers ADD COLUMN custom_trade_label TEXT;
ALTER TABLE workers ADD COLUMN custom_trade_label_kn TEXT;
ALTER TABLE workers ADD COLUMN secondary_trades_json TEXT NOT NULL DEFAULT '[]';

UPDATE workers SET trade_code = trade_type WHERE trade_code IS NULL;

CREATE INDEX IF NOT EXISTS idx_workers_tenant_trade_code
  ON workers(tenant_id, status, trade_code);
