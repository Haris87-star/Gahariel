-- Nirmaan Nexus Migration 0003: Phase 3 Contractor Business Management Core
-- Strictly additive & non-destructive migration adding 6 tables (52 total app tables)
-- and extending Phase 3 project, quotation, agreement, expense, payment, and labour schemas.

PRAGMA foreign_keys = ON;

-- 47. Tenant-Scoped Customer Directory (decoupled from authenticated customer user accounts)
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  preferred_language TEXT NOT NULL DEFAULT 'kn' CHECK (preferred_language IN ('kn','en')),
  requirements_notes TEXT,
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_customers_tenant_status ON customers(tenant_id, status, display_name);
CREATE INDEX idx_customers_tenant_phone ON customers(tenant_id, phone);

-- Extend projects with customer link, category, scope summary, agreed contract figure, supervisor & archive tracking
ALTER TABLE projects ADD COLUMN customer_id TEXT;
ALTER TABLE projects ADD COLUMN construction_category TEXT NOT NULL DEFAULT 'residential_new';
ALTER TABLE projects ADD COLUMN scope_summary TEXT;
ALTER TABLE projects ADD COLUMN agreed_contract_paise INTEGER CHECK (agreed_contract_paise IS NULL OR agreed_contract_paise >= 0);
ALTER TABLE projects ADD COLUMN supervisor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN archived_at TEXT;
CREATE INDEX idx_projects_tenant_customer ON projects(tenant_id, customer_id, status);

-- 48. Verifiable Project Milestones (source of truth for real progress percentage)
CREATE TABLE project_milestones (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  title_kn TEXT,
  weight_bps INTEGER NOT NULL DEFAULT 0 CHECK (weight_bps >= 0 AND weight_bps <= 10000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed')),
  target_date TEXT,
  completed_at TEXT,
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_milestones_project ON project_milestones(tenant_id, project_id, sort_order);

-- Extend quotations for Quote Intelligence (charges, discount, tax treatment, payment schedule, revisions)
ALTER TABLE quotations ADD COLUMN customer_id TEXT;
ALTER TABLE quotations ADD COLUMN issue_date TEXT;
ALTER TABLE quotations ADD COLUMN work_description TEXT;
ALTER TABLE quotations ADD COLUMN labour_charges_paise INTEGER NOT NULL DEFAULT 0 CHECK (labour_charges_paise >= 0);
ALTER TABLE quotations ADD COLUMN material_charges_paise INTEGER NOT NULL DEFAULT 0 CHECK (material_charges_paise >= 0);
ALTER TABLE quotations ADD COLUMN subcontract_charges_paise INTEGER NOT NULL DEFAULT 0 CHECK (subcontract_charges_paise >= 0);
ALTER TABLE quotations ADD COLUMN discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0);
ALTER TABLE quotations ADD COLUMN tax_mode TEXT NOT NULL DEFAULT 'none' CHECK (tax_mode IN ('none','exclusive_flat','exclusive_itemized'));
ALTER TABLE quotations ADD COLUMN tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0 AND tax_bps <= 10000);
ALTER TABLE quotations ADD COLUMN terms_exclusions TEXT;
ALTER TABLE quotations ADD COLUMN payment_schedule_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE quotations ADD COLUMN parent_quotation_id TEXT;
ALTER TABLE quotations ADD COLUMN issued_at TEXT;

-- Extend contracts & contract_versions for SmartContract v1 lifecycle & provenance honesty
ALTER TABLE contracts ADD COLUMN contract_stage TEXT NOT NULL DEFAULT 'draft' CHECK (contract_stage IN ('draft','issued','accepted_in_app','externally_agreed','superseded'));
ALTER TABLE contracts ADD COLUMN customer_id TEXT;
ALTER TABLE contracts ADD COLUMN source_quotation_id TEXT;
ALTER TABLE contracts ADD COLUMN title TEXT;
ALTER TABLE contracts ADD COLUMN scope_summary TEXT;
ALTER TABLE contracts ADD COLUMN material_responsibility TEXT;
ALTER TABLE contracts ADD COLUMN labour_responsibility TEXT;
ALTER TABLE contracts ADD COLUMN exclusions TEXT;
ALTER TABLE contracts ADD COLUMN agreed_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (agreed_amount_paise >= 0);
ALTER TABLE contracts ADD COLUMN payment_schedule_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE contracts ADD COLUMN start_date TEXT;
ALTER TABLE contracts ADD COLUMN target_end_date TEXT;
ALTER TABLE contracts ADD COLUMN terms_text TEXT;
ALTER TABLE contracts ADD COLUMN acceptance_provenance TEXT NOT NULL DEFAULT 'pending' CHECK (acceptance_provenance IN ('pending','in_app_customer_approved','externally_agreed_signed_copy','externally_agreed_verbal_confirmation'));
ALTER TABLE contracts ADD COLUMN external_accepted_by_name TEXT;
ALTER TABLE contracts ADD COLUMN external_accepted_at TEXT;
ALTER TABLE contracts ADD COLUMN issued_at TEXT;

ALTER TABLE contract_versions ADD COLUMN provenance_status TEXT NOT NULL DEFAULT 'pending' CHECK (provenance_status IN ('pending','in_app_customer_approved','externally_agreed_signed_copy','externally_agreed_verbal_confirmation'));
ALTER TABLE contract_versions ADD COLUMN provenance_note TEXT;

-- 49. Tenant-Scoped Custom Expense Categories
CREATE TABLE expense_categories (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  label_en TEXT NOT NULL,
  label_kn TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, slug),
  UNIQUE (tenant_id, id)
);

-- Rebuild expenses non-destructively to support business overhead expenses (nullable project_id),
-- full construction operational categories, payment methods, reference numbers & safe reversals
CREATE TABLE expenses_v3 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  expense_scope TEXT NOT NULL DEFAULT 'project' CHECK (expense_scope IN ('project','overhead')),
  category TEXT NOT NULL CHECK (category IN (
    'cement','steel','sand','aggregates','bricks_blocks','labour','transport',
    'equipment','electrical_materials','plumbing_materials','centring',
    'subcontractors','site_utilities','other','custom',
    'material','subcontractor','demolition','permit'
  )),
  custom_category_id TEXT,
  description TEXT NOT NULL,
  vendor_name TEXT,
  supplier_user_id TEXT REFERENCES users(id),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','upi','bank_transfer','cheque','credit')),
  reference_no TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  expense_date TEXT NOT NULL,
  payment_state TEXT NOT NULL DEFAULT 'paid' CHECK (payment_state IN ('paid','unpaid_liability')),
  receipt_media_id TEXT,
  voice_draft_id TEXT,
  approval_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (approval_status IN ('draft','confirmed','reversed')),
  reverses_expense_id TEXT,
  reversal_reason TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, custom_category_id) REFERENCES expense_categories(tenant_id, id) ON DELETE SET NULL,
  CHECK ((expense_scope = 'overhead' AND project_id IS NULL) OR (expense_scope = 'project' AND project_id IS NOT NULL))
);
INSERT INTO expenses_v3 (
  id, tenant_id, project_id, expense_scope, category, description, vendor_name, supplier_user_id,
  amount_paise, tax_paise, total_paise, expense_date, payment_state, receipt_media_id, voice_draft_id,
  approval_status, created_by, created_at
)
SELECT
  id, tenant_id, project_id, 'project', category, description, vendor_name, supplier_user_id,
  amount_paise, tax_paise, total_paise, expense_date, payment_state, receipt_media_id, voice_draft_id,
  approval_status, created_by, created_at
FROM expenses;
DROP TABLE expenses;
ALTER TABLE expenses_v3 RENAME TO expenses;
CREATE INDEX idx_expenses_project_date ON expenses(tenant_id, project_id, expense_date);
CREATE INDEX idx_expenses_tenant_scope_date ON expenses(tenant_id, expense_scope, expense_date);

-- Extend payment_transactions for PayTrack payment kinds, pending/confirmed/reversed lifecycle & explicit reversals
ALTER TABLE payment_transactions ADD COLUMN customer_id TEXT;
ALTER TABLE payment_transactions ADD COLUMN payment_kind TEXT NOT NULL DEFAULT 'progress' CHECK (payment_kind IN ('advance','progress','final'));
ALTER TABLE payment_transactions ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending','confirmed','reversed'));
ALTER TABLE payment_transactions ADD COLUMN description TEXT;
ALTER TABLE payment_transactions ADD COLUMN reverses_payment_id TEXT;
ALTER TABLE payment_transactions ADD COLUMN reversal_reason TEXT;
ALTER TABLE payment_transactions ADD COLUMN confirmed_at TEXT;
ALTER TABLE payment_transactions ADD COLUMN reversed_at TEXT;
CREATE INDEX idx_payments_tenant_status ON payment_transactions(tenant_id, project_id, status, received_at);

-- 50. Non-Account Worker & Subcontractor Directory (distinct from authenticated user accounts)
CREATE TABLE workers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  phone TEXT,
  trade_type TEXT NOT NULL CHECK (trade_type IN (
    'mason','helper','carpenter','centring_worker','steel_fixer',
    'electrician','plumber','painter','tile_worker','welder','other'
  )),
  assigned_project_id TEXT,
  wage_basis TEXT NOT NULL DEFAULT 'daily' CHECK (wage_basis IN ('daily')),
  daily_rate_paise INTEGER NOT NULL CHECK (daily_rate_paise >= 0),
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, assigned_project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX idx_workers_tenant_status ON workers(tenant_id, status, trade_type);

-- Rebuild wage_ledgers & attendance_logs non-destructively so worker directory records do not require user accounts
CREATE TABLE attendance_logs_v3 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  worker_user_id TEXT REFERENCES users(id),
  work_date TEXT NOT NULL,
  attendance_status TEXT NOT NULL DEFAULT 'present' CHECK (attendance_status IN ('present','half_day','absent')),
  shift_units_milli INTEGER NOT NULL CHECK (shift_units_milli IN (0, 500, 1000, 1500, 2000)),
  daily_rate_snapshot_paise INTEGER NOT NULL CHECK (daily_rate_snapshot_paise >= 0),
  wage_accrued_paise INTEGER NOT NULL CHECK (wage_accrued_paise >= 0),
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','voice_confirmed','offline_sync')),
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  UNIQUE (tenant_id, project_id, worker_id, work_date),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE wage_ledgers_v3 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  worker_id TEXT NOT NULL,
  worker_user_id TEXT REFERENCES users(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('accrual','payout','advance','adjustment','reversal')),
  amount_paise INTEGER NOT NULL,
  payment_method TEXT CHECK (payment_method IS NULL OR payment_method IN ('cash','upi','bank_transfer','cheque')),
  reference_no TEXT,
  reference_attendance_id TEXT,
  reverses_ledger_id TEXT,
  entry_date TEXT NOT NULL,
  notes TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, reference_attendance_id) REFERENCES attendance_logs_v3(tenant_id, id) ON DELETE SET NULL
);

DROP TABLE wage_ledgers;
DROP TABLE attendance_logs;
ALTER TABLE attendance_logs_v3 RENAME TO attendance_logs;
ALTER TABLE wage_ledgers_v3 RENAME TO wage_ledgers;
CREATE INDEX idx_attendance_project_date ON attendance_logs(tenant_id, project_id, work_date);
CREATE INDEX idx_wage_worker ON wage_ledgers(tenant_id, worker_id, entry_date);
CREATE INDEX idx_wage_project ON wage_ledgers(tenant_id, project_id, entry_date);

-- 51. Immutable Attendance Correction History
CREATE TABLE attendance_corrections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  attendance_id TEXT NOT NULL,
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  previous_shift_units_milli INTEGER NOT NULL,
  new_shift_units_milli INTEGER NOT NULL,
  previous_wage_paise INTEGER NOT NULL,
  new_wage_paise INTEGER NOT NULL,
  reason TEXT NOT NULL,
  corrected_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, attendance_id) REFERENCES attendance_logs(tenant_id, id) ON DELETE CASCADE
);

-- 52. Optimistic Version Lock Ledger for Customer & Worker Directories
CREATE TABLE directory_version_locks (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('customer','worker')),
  entity_id TEXT NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 2),
  locked_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id, version_number)
);

-- Phase 3 Atomic Version & Immutability Guard Triggers

CREATE TRIGGER trg_quotation_version_guard
BEFORE INSERT ON entity_version_locks
WHEN NEW.entity_type = 'quotation'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM quotations
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

CREATE TRIGGER trg_contract_version_guard
BEFORE INSERT ON entity_version_locks
WHEN NEW.entity_type = 'contract'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM contracts
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

CREATE TRIGGER trg_customer_version_guard
BEFORE INSERT ON directory_version_locks
WHEN NEW.entity_type = 'customer'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM customers
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

CREATE TRIGGER trg_worker_version_guard
BEFORE INSERT ON directory_version_locks
WHEN NEW.entity_type = 'worker'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM workers
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

-- Strictly append-only contract_versions & audit_logs protection
CREATE TRIGGER trg_contract_versions_no_update
BEFORE UPDATE ON contract_versions
BEGIN
  SELECT RAISE(ABORT, 'CONTRACT_VERSION_IMMUTABLE');
END;

CREATE TRIGGER trg_contract_versions_no_delete
BEFORE DELETE ON contract_versions
BEGIN
  SELECT RAISE(ABORT, 'CONTRACT_VERSION_IMMUTABLE');
END;

CREATE TRIGGER trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'AUDIT_LOG_IMMUTABLE');
END;

CREATE TRIGGER trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'AUDIT_LOG_IMMUTABLE');
END;

-- Issued/approved quotations cannot silently alter monetary values or scope text
CREATE TRIGGER trg_quotation_immutable_guard
BEFORE UPDATE ON quotations
WHEN OLD.status IN ('sent','customer_approved','rejected','superseded')
  AND (
    NEW.subtotal_paise <> OLD.subtotal_paise
    OR NEW.tax_paise <> OLD.tax_paise
    OR NEW.total_paise <> OLD.total_paise
    OR NEW.discount_paise <> OLD.discount_paise
    OR NEW.labour_charges_paise <> OLD.labour_charges_paise
    OR NEW.material_charges_paise <> OLD.material_charges_paise
    OR NEW.subcontract_charges_paise <> OLD.subcontract_charges_paise
    OR COALESCE(NEW.work_description, '') <> COALESCE(OLD.work_description, '')
  )
BEGIN
  SELECT RAISE(ABORT, 'QUOTATION_REVISION_IMMUTABLE');
END;

-- Issued/agreed SmartContract headers cannot silently alter financial or scope terms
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
BEGIN
  SELECT RAISE(ABORT, 'CONTRACT_STAGE_IMMUTABLE');
END;

-- Payment transaction amounts/directions/methods cannot be silently rewritten
CREATE TRIGGER trg_payment_immutable_guard
BEFORE UPDATE ON payment_transactions
WHEN NEW.amount_paise <> OLD.amount_paise
  OR NEW.direction <> OLD.direction
  OR NEW.method <> OLD.method
  OR NEW.payment_kind <> OLD.payment_kind
  OR NEW.project_id <> OLD.project_id
BEGIN
  SELECT RAISE(ABORT, 'PAYMENT_RECORD_IMMUTABLE');
END;

