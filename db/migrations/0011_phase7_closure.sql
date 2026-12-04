-- Phase 7 Targeted Final Acceptance Closure
-- 1. Immutable Supplier Credit Notes & Returns Provenance
CREATE TABLE IF NOT EXISTS supplier_credit_notes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  credit_amount_paise INTEGER NOT NULL CHECK (credit_amount_paise > 0),
  liability_reduction_paise INTEGER NOT NULL DEFAULT 0 CHECK (liability_reduction_paise >= 0),
  supplier_credit_available_paise INTEGER NOT NULL DEFAULT 0 CHECK (supplier_credit_available_paise >= 0),
  refund_cash_paise INTEGER NOT NULL DEFAULT 0 CHECK (refund_cash_paise >= 0),
  reason TEXT NOT NULL,
  note_date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES suppliers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, purchase_id) REFERENCES supplier_purchases(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_supplier_credit_notes_purchase
  ON supplier_credit_notes (tenant_id, purchase_id, note_date DESC);

CREATE TRIGGER IF NOT EXISTS trg_supplier_credit_notes_no_update
BEFORE UPDATE ON supplier_credit_notes
BEGIN
  SELECT RAISE(ABORT, 'SUPPLIER_CREDIT_NOTE_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS trg_supplier_credit_notes_no_delete
BEFORE DELETE ON supplier_credit_notes
BEGIN
  SELECT RAISE(ABORT, 'SUPPLIER_CREDIT_NOTE_IMMUTABLE');
END;

-- 2. Weekly Account Reviews: Immutable Versioning & Duplicate Review Prevention
ALTER TABLE weekly_account_reviews ADD COLUMN supersedes_review_id TEXT;
ALTER TABLE weekly_account_reviews ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE weekly_account_reviews ADD COLUMN project_scope_key TEXT NOT NULL DEFAULT '__ALL__';

CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_reviews_active_period
  ON weekly_account_reviews (tenant_id, project_scope_key, period_start_date, period_end_date)
  WHERE status = 'reviewed';

CREATE TRIGGER IF NOT EXISTS trg_weekly_reviews_no_delete
BEFORE DELETE ON weekly_account_reviews
BEGIN
  SELECT RAISE(ABORT, 'WEEKLY_REVIEW_IMMUTABLE');
END;

-- 3. Atomic VoiceOS Draft Confirmation State Guard
CREATE TRIGGER IF NOT EXISTS trg_voice_draft_atomic_confirm_guard
BEFORE UPDATE ON voice_drafts
WHEN NEW.status = 'confirmed' AND (OLD.status != 'pending_confirmation' OR NEW.version != OLD.version + 1)
BEGIN
  SELECT RAISE(ABORT, 'VOICE_DRAFT_STATE_CONFLICT');
END;
