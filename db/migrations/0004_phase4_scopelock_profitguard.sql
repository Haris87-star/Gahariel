-- Phase 4: ScopeLock & ProfitGuard Schema Extensions (Strictly Additive & Non-Destructive)
-- Preserves all Phase 1-3 tables and data while adding atomic CR locks, recoverable material
-- credit tracking, ProfitGuard budgets & commitments, and immutable event triggers.

-- 1. Extend change_requests with Phase 4 approval bindings, internal contractor cost delta,
-- mixed-scope defect rework flag, canonical digest, and rebase traceability.
ALTER TABLE change_requests ADD COLUMN contractor_internal_cost_delta_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE change_requests ADD COLUMN tax_basis_note TEXT;
ALTER TABLE change_requests ADD COLUMN mixed_scope_approved INTEGER NOT NULL DEFAULT 0 CHECK (mixed_scope_approved IN (0,1));
ALTER TABLE change_requests ADD COLUMN contractor_approved_by TEXT REFERENCES users(id);
ALTER TABLE change_requests ADD COLUMN contractor_approved_at TEXT;
ALTER TABLE change_requests ADD COLUMN customer_approved_by TEXT REFERENCES users(id);
ALTER TABLE change_requests ADD COLUMN customer_approved_at TEXT;
ALTER TABLE change_requests ADD COLUMN approved_snapshot_sha256 TEXT;
ALTER TABLE change_requests ADD COLUMN implementation_credit_payment_id TEXT;
ALTER TABLE change_requests ADD COLUMN rebased_from_version_id TEXT;
ALTER TABLE change_requests ADD COLUMN voice_draft_id TEXT;

CREATE INDEX idx_cr_contract_base_state
  ON change_requests(tenant_id, contract_id, base_contract_version_id, state);

-- 2. Extend change_request_items with contractor-only internal cost delta
ALTER TABLE change_request_items ADD COLUMN estimated_internal_cost_delta_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE change_request_items ADD COLUMN item_notes TEXT;

-- 3. Extend payment_transactions with linked contract version for ScopeLock refund/credit traceability
ALTER TABLE payment_transactions ADD COLUMN linked_contract_version_id TEXT;

-- 4. Recoverable Material Settlement Records (ScopeLock partial cancellation & salvage tracking)
CREATE TABLE change_request_material_recoveries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  change_request_id TEXT NOT NULL,
  material_reference_key TEXT,
  material_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  recovery_type TEXT NOT NULL CHECK (recovery_type IN (
    'supplier_return',
    'same_project_reuse',
    'approved_project_transfer',
    'non_recoverable',
    'partial_recovery',
    'restocking_charge'
  )),
  original_purchase_paise INTEGER NOT NULL CHECK (original_purchase_paise >= 0),
  estimated_recovery_paise INTEGER NOT NULL DEFAULT 0 CHECK (estimated_recovery_paise >= 0),
  verified_recovery_paise INTEGER CHECK (verified_recovery_paise IS NULL OR verified_recovery_paise >= 0),
  restocking_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (restocking_charge_paise >= 0),
  destination_project_id TEXT,
  status TEXT NOT NULL DEFAULT 'estimated' CHECK (status IN ('estimated','verified','credited','cancelled')),
  notes TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  verified_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, change_request_id) REFERENCES change_requests(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, destination_project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_cr_mat_rec_cr ON change_request_material_recoveries(tenant_id, change_request_id, status);
CREATE UNIQUE INDEX idx_cr_mat_rec_unique_ref
  ON change_request_material_recoveries(tenant_id, project_id, material_reference_key)
  WHERE material_reference_key IS NOT NULL AND status IN ('estimated','verified','credited');

-- 5. Atomic Contract Implementation Lock (prevents two concurrent CR implementations on same base version)
CREATE TABLE contract_implementation_locks (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL,
  base_contract_version_id TEXT NOT NULL,
  implementing_change_request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, contract_id, base_contract_version_id),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES contracts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, base_contract_version_id) REFERENCES contract_versions(tenant_id, id),
  FOREIGN KEY (tenant_id, implementing_change_request_id) REFERENCES change_requests(tenant_id, id)
);

-- 6. ProfitGuard: Project Budget Baselines & Open Unincurred Commitments
CREATE TABLE project_budgets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  original_estimated_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (original_estimated_cost_paise >= 0),
  approved_cr_cost_delta_paise INTEGER NOT NULL DEFAULT 0,
  manual_remaining_uncommitted_paise INTEGER CHECK (manual_remaining_uncommitted_paise IS NULL OR manual_remaining_uncommitted_paise >= 0),
  min_margin_warning_bps INTEGER NOT NULL DEFAULT 1000 CHECK (min_margin_warning_bps >= 0 AND min_margin_warning_bps <= 10000),
  variance_threshold_bps INTEGER NOT NULL DEFAULT 1000 CHECK (variance_threshold_bps >= 0 AND variance_threshold_bps <= 10000),
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, project_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE project_commitments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  original_committed_paise INTEGER NOT NULL CHECK (original_committed_paise > 0),
  incurred_consumed_paise INTEGER NOT NULL DEFAULT 0 CHECK (incurred_consumed_paise >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','partially_incurred','fulfilled','cancelled')),
  expected_date TEXT,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  CHECK (incurred_consumed_paise <= original_committed_paise)
);

CREATE INDEX idx_commitments_project_status ON project_commitments(tenant_id, project_id, status);

-- Link incurred expenses cleanly to open commitments to avoid double counting in ProfitGuard
ALTER TABLE expenses ADD COLUMN commitment_id TEXT;
CREATE INDEX idx_expenses_commitment ON expenses(tenant_id, commitment_id) WHERE commitment_id IS NOT NULL;

-- 7. Database-Level Optimistic Locking, Concurrency & Append-Only Triggers

-- Guard change_requests against concurrent stale updates inside D1 batches
CREATE TRIGGER trg_change_request_version_guard
BEFORE INSERT ON entity_version_locks
WHEN NEW.entity_type = 'change_request'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM change_requests
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

-- Strictly require contract implementation locks to match current_version_id atomically
CREATE TRIGGER trg_contract_impl_lock_stale_guard
BEFORE INSERT ON contract_implementation_locks
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM contracts c
      WHERE c.tenant_id = NEW.tenant_id
        AND c.id = NEW.contract_id
        AND c.current_version_id = NEW.base_contract_version_id
        AND c.contract_stage IN ('issued','accepted_in_app','externally_agreed')
    )
    THEN RAISE(ABORT, 'CONTRACT_VERSION_STALE')
  END;
END;

-- Replace 0003 contract immutability trigger so silent updates remain strictly blocked,
-- while authorized ScopeLock implementation updates linked to a newly inserted append-only
-- contract_versions record advance current_version_id atomically.
DROP TRIGGER IF EXISTS trg_contract_immutable_guard;

CREATE TRIGGER trg_contract_immutable_guard
BEFORE UPDATE ON contracts
WHEN OLD.contract_stage <> 'draft'
  AND (
    NEW.agreed_amount_paise <> OLD.agreed_amount_paise
    OR COALESCE(NEW.scope_summary, '') <> COALESCE(OLD.scope_summary, '')
    OR COALESCE(NEW.material_responsibility, '') <> COALESCE(OLD.material_responsibility, '')
    OR COALESCE(NEW.labour_responsibility, '') <> COALESCE(OLD.labour_responsibility, '')
    OR COALESCE(NEW.exclusions, '') <> COALESCE(OLD.exclusions, '')
    OR COALESCE(NEW.terms_text, '') <> COALESCE(OLD.terms_text, '')
  )
  AND NOT (
    COALESCE(NEW.current_version_id, '') <> COALESCE(OLD.current_version_id, '')
    AND NEW.version = OLD.version + 1
    AND EXISTS (
      SELECT 1 FROM contract_versions cv
      WHERE cv.tenant_id = NEW.tenant_id
        AND cv.contract_id = NEW.id
        AND cv.id = NEW.current_version_id
        AND cv.parent_version_id = OLD.current_version_id
        AND cv.source_change_request_id IS NOT NULL
        AND cv.revised_value_paise = NEW.agreed_amount_paise
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'CONTRACT_STAGE_IMMUTABLE');
END;

-- Strictly append-only change_request_events protection (AGENTS.md Rule 2.5)
CREATE TRIGGER trg_change_request_events_no_update
BEFORE UPDATE ON change_request_events
BEGIN
  SELECT RAISE(ABORT, 'CHANGE_REQUEST_EVENT_IMMUTABLE');
END;

CREATE TRIGGER trg_change_request_events_no_delete
BEFORE DELETE ON change_request_events
BEGIN
  SELECT RAISE(ABORT, 'CHANGE_REQUEST_EVENT_IMMUTABLE');
END;
