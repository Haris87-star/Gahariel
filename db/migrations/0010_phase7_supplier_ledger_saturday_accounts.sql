-- Phase 7 Addendum: Worker Recognition, Supplier Credit & Payables Ledger, and Saturday Business Accounts

-- 1. Recognizable My Workers Directory (nickname EN/KN without facial recognition or biometrics)
ALTER TABLE workers ADD COLUMN nickname TEXT;
ALTER TABLE workers ADD COLUMN nickname_kn TEXT;

-- 2. Suppliers Directory (does not require supplier app account)
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  phone TEXT,
  gstin TEXT,
  notes TEXT,
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_suppliers_tenant_status
  ON suppliers (tenant_id, status, display_name);

CREATE TABLE IF NOT EXISTS supplier_version_locks (
  tenant_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  locked_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, supplier_id, version_number)
);

-- 3. Individual Supplier Purchases (full paid, partial paid, or unpaid credit; PO-linked or non-PO)
CREATE TABLE IF NOT EXISTS supplier_purchases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  purchase_order_id TEXT,
  purchase_date TEXT NOT NULL,
  due_date TEXT,
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise > 0),
  paid_at_purchase_paise INTEGER NOT NULL DEFAULT 0 CHECK (paid_at_purchase_paise >= 0),
  advance_applied_paise INTEGER NOT NULL DEFAULT 0 CHECK (advance_applied_paise >= 0),
  credit_note_paise INTEGER NOT NULL DEFAULT 0 CHECK (credit_note_paise >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','partially_paid','settled','cancelled')),
  description TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES suppliers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_supplier_purchases_tenant_supplier
  ON supplier_purchases (tenant_id, supplier_id, purchase_date ASC);
CREATE INDEX IF NOT EXISTS idx_supplier_purchases_tenant_project
  ON supplier_purchases (tenant_id, project_id, purchase_date DESC);

-- 4. Supplier Payments & Advances (confirmed cash outflows, advances, and audited reversals)
CREATE TABLE IF NOT EXISTS supplier_payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL,
  project_id TEXT,
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','bank_transfer','cheque')),
  reference_no TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  payment_kind TEXT NOT NULL CHECK (payment_kind IN ('purchase_settlement','advance','refund_reversal')),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','reversed')),
  reversed_payment_id TEXT,
  notes TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES suppliers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_tenant_supplier
  ON supplier_payments (tenant_id, supplier_id, payment_date DESC);

-- 5. Explicit Payment / Advance / Credit-Note Allocations to Individual Purchases
CREATE TABLE IF NOT EXISTS supplier_payment_allocations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  payment_id TEXT,
  purchase_id TEXT NOT NULL,
  allocated_paise INTEGER NOT NULL CHECK (allocated_paise > 0),
  allocation_type TEXT NOT NULL CHECK (allocation_type IN ('cash_payment','advance_application','credit_note')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, purchase_id) REFERENCES supplier_purchases(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_supplier_alloc_purchase
  ON supplier_payment_allocations (tenant_id, purchase_id);

-- 6. Owner Capital & Loans (kept strictly separate from construction revenue and expenses)
CREATE TABLE IF NOT EXISTS owner_capital_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('loan_in','loan_repayment','owner_contribution','owner_withdrawal')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  entry_date TEXT NOT NULL,
  notes TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_owner_capital_tenant_date
  ON owner_capital_entries (tenant_id, entry_date DESC);

-- 7. Saturday Business Accounts Weekly Statement Snapshots
CREATE TABLE IF NOT EXISTS weekly_account_reviews (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  period_start_date TEXT NOT NULL,
  period_end_date TEXT NOT NULL,
  review_day TEXT NOT NULL DEFAULT 'saturday',
  summary_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reviewed' CHECK (status IN ('reviewed','superseded')),
  reviewed_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_weekly_reviews_tenant_period
  ON weekly_account_reviews (tenant_id, period_start_date DESC, period_end_date DESC);
