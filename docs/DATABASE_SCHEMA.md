# Database Schema — Cloudflare D1 (SQLite)

All tables use SQLite strict conventions compatible with Cloudflare D1 (`PRAGMA foreign_keys = ON;`).
**Canonical Table Inventory (`0001`–`0006`):** **63 application tables** (`db/migrations/0001_init.sql`: `39` + `0002_phase2_auth_and_guards.sql`: `7` + `0003_phase3_contractor_core.sql`: `6` net + `0004_phase4_scopelock_profitguard.sql`: `4` + `0005_phase5_clientconnect_leadconnect.sql`: `4` + `0006_phase5_extensions.sql`: `3`), plus **3 SQLite / Cloudflare D1 internal metadata tables** (`d1_migrations`, `_cf_KV`, `sqlite_sequence`) = **`66` total SQLite tables** on Cloudflare D1. _(Schema progression: `0001` = 39 app; `0002` = 46 app; `0003` = 52 app / 55 total; `0004` = 56 app / 59 total; `0005` = 60 app / 63 total; `0006` = 63 app / 66 total.)_

## 1. Global Schema Conventions

- **Primary Keys:** `id TEXT PRIMARY KEY` (ULID or UUIDv4 generated server-side).
- **Multi-Tenant Scoping & Composite Cross-Tenant FK Guard:** Every tenant-owned table includes `tenant_id TEXT NOT NULL REFERENCES tenants(id)`. Every tenant-owned parent table defines `UNIQUE (tenant_id, id)`, and child tables enforce **composite foreign keys** `FOREIGN KEY (tenant_id, <ref_id>) REFERENCES <parent>(tenant_id, id)` so SQLite physically rejects any cross-tenant reference even if a bug supplies a foreign ID from another tenant. Every composite index on tenant tables begins with `tenant_id`.
- **Exact Money & Quantities:**
  - Currency: `INTEGER` in **paise** (`1 INR = 100 paise`), suffixed `*_paise`. Bounded within safe commercial integer range (`|v| <= 1_000_000_000_000` paise = ₹10,000 crore, well inside IEEE-754 `Number.MAX_SAFE_INTEGER`).
  - Quantities/Measurements: `INTEGER` in **milli-units** (`1.000` unit = `1000`), suffixed `*_milli`.
  - Tax / Margin / Share Rates: `INTEGER` in **basis points** (`100.00% = 10000`, `18.00% GST = 1800`), suffixed `*_bps`.
- **Optimistic Concurrency:** Mutable workflow entities include `version INTEGER NOT NULL DEFAULT 1`.
- **Timestamps:** ISO-8601 UTC `TEXT NOT NULL` (e.g., `2026-12-02T13:15:00.000Z`).
- **Immutability:** `contract_versions`, `change_request_events`, `audit_logs`, and finalized `payment_transactions` are append-only (corrections use reversing entries or superseding versions).

---

## 2. Core Identity, Tenancy & Access Tables

```sql
CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  legal_name TEXT,
  gstin TEXT,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  state TEXT NOT NULL DEFAULT 'Karnataka',
  branding_json TEXT NOT NULL DEFAULT '{}', -- logo_asset_id, accent overrides, tagline
  settings_json TEXT NOT NULL DEFAULT '{}', -- default_locale, tax_mode, working_hours
  subscription_tier TEXT NOT NULL DEFAULT 'pilot_free' CHECK (subscription_tier IN ('pilot_free','starter','pro','suspended')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','pending_deletion')),
  owner_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  phone_e164 TEXT UNIQUE,
  display_name TEXT NOT NULL,
  preferred_locale TEXT NOT NULL DEFAULT 'kn' CHECK (preferred_locale IN ('kn','en')),
  high_contrast_pref INTEGER NOT NULL DEFAULT 0 CHECK (high_contrast_pref IN (0,1)),
  password_hash TEXT, -- Nullable legacy column; Phase 2+ uses passwordless WebAuthn passkeys + recovery_codes (ADR-013)
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked','disabled','suspended')),
  is_platform_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_platform_admin IN (0,1)),
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL)
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_secret_hash TEXT NOT NULL,
  active_tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  device_label TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id, revoked_at);

CREATE TABLE tenant_memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL CHECK (role_code IN (
    'contractor_owner','contractor_manager','supervisor_engineer',
    'worker_subcontractor','customer','supplier','accountant'
  )),
  trade_type TEXT, -- plumber, electrician, mason, centring, bar_bender, carpenter, painter, tile_worker, daily_labour, other
  daily_rate_paise INTEGER CHECK (daily_rate_paise IS NULL OR daily_rate_paise >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','removed')),
  invited_by_user_id TEXT REFERENCES users(id),
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, user_id, role_code),
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_tm_tenant_user ON tenant_memberships(tenant_id, user_id, status);
```

---

## 3. Projects, Leads, Quotations & Append-Only Contracts

```sql
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  name_kn TEXT,
  site_address TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  status TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning','active','paused','handover','completed','terminated')),
  cover_media_id TEXT,
  start_date TEXT,
  target_end_date TEXT,
  estimated_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost_paise >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_projects_tenant_status ON projects(tenant_id, status);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL,
  project_id TEXT,
  target_email TEXT,
  target_phone_e164 TEXT,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  invited_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_invitations_tenant ON invitations(tenant_id, expires_at);

CREATE TABLE project_memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_role TEXT NOT NULL CHECK (project_role IN (
    'contractor_manager','supervisor_engineer','worker_subcontractor','customer','supplier','accountant'
  )),
  assigned_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, project_id, user_id, project_role),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_pm_lookup ON project_memberships(tenant_id, user_id, project_id);

CREATE TABLE leads (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'public_web' CHECK (source IN ('public_web','referral','manual')),
  customer_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  email TEXT,
  site_location TEXT,
  scope_summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','quoted','converted','archived')),
  converted_project_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, converted_project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX idx_leads_tenant ON leads(tenant_id, status, created_at);

CREATE TABLE quotations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  quote_number TEXT NOT NULL,
  revision_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','customer_approved','rejected','superseded')),
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  valid_until TEXT,
  notes TEXT,
  approved_by_user_id TEXT REFERENCES users(id),
  approved_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, quote_number, revision_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_quotes_project ON quotations(tenant_id, project_id, status);

CREATE TABLE quotation_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  quotation_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  description_kn TEXT,
  unit TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli >= 0),
  unit_rate_paise INTEGER NOT NULL CHECK (unit_rate_paise >= 0),
  estimated_cost_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost_rate_paise >= 0), -- PRIVATE to contractor
  tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0 AND tax_bps <= 10000),
  line_subtotal_paise INTEGER NOT NULL,
  line_tax_paise INTEGER NOT NULL,
  line_total_paise INTEGER NOT NULL,
  FOREIGN KEY (tenant_id, quotation_id) REFERENCES quotations(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_qi_quote ON quotation_items(tenant_id, quotation_id, sort_order);

CREATE TABLE contracts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  contract_number TEXT NOT NULL,
  current_version_id TEXT, -- updated atomically only when a new immutable contract_version is appended
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','completed','terminated')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, contract_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);

-- APPEND-ONLY: Never UPDATE or DELETE rows in contract_versions
CREATE TABLE contract_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  parent_version_id TEXT,
  source_quotation_id TEXT,
  source_change_request_id TEXT, -- populated for v2+ created by implemented ScopeLock CR
  scope_snapshot_json TEXT NOT NULL, -- canonical JSON of approved scope items (excluding private contractor cost rates)
  terms_json TEXT NOT NULL,
  original_value_paise INTEGER NOT NULL,
  revised_value_paise INTEGER NOT NULL,
  contractor_approved_by TEXT NOT NULL REFERENCES users(id),
  contractor_approved_at TEXT NOT NULL,
  customer_approved_by TEXT NOT NULL REFERENCES users(id),
  customer_approved_at TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, contract_id, version_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES contracts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, parent_version_id) REFERENCES contract_versions(tenant_id, id),
  FOREIGN KEY (tenant_id, source_quotation_id) REFERENCES quotations(tenant_id, id)
);
CREATE INDEX idx_cv_contract ON contract_versions(tenant_id, contract_id, version_number);
```

---

## 4. ScopeLock Change Management Tables

```sql
CREATE TABLE change_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  contract_id TEXT NOT NULL,
  base_contract_version_id TEXT NOT NULL,
  cr_number TEXT NOT NULL,
  change_type TEXT NOT NULL CHECK (change_type IN (
    'add_work','modify_spec','modify_dimensions','replace_work',
    'cancel_unstarted','cancel_partial','cancel_demolition',
    'temporary_suspension','project_termination','defect_rework'
  )),
  title TEXT NOT NULL,
  title_kn TEXT,
  description TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN (
    'draft','submitted','under_review','clarification_requested',
    'contractor_approved','customer_approved','rejected','withdrawn',
    'disputed','superseded','implemented'
  )),
  requested_by_user_id TEXT NOT NULL REFERENCES users(id),
  requested_by_role TEXT NOT NULL,
  -- Deterministic Settlement Breakdown (paise)
  original_work_value_paise INTEGER NOT NULL DEFAULT 0,
  revised_work_value_paise INTEGER NOT NULL DEFAULT 0,
  completed_work_value_paise INTEGER NOT NULL DEFAULT 0,
  remaining_work_value_paise INTEGER NOT NULL DEFAULT 0,
  material_purchases_paise INTEGER NOT NULL DEFAULT 0,
  recoverable_material_credit_paise INTEGER NOT NULL DEFAULT 0,
  labour_commitments_paise INTEGER NOT NULL DEFAULT 0,
  demolition_rework_paise INTEGER NOT NULL DEFAULT 0,
  additional_eligible_expenses_paise INTEGER NOT NULL DEFAULT 0,
  tax_delta_paise INTEGER NOT NULL DEFAULT 0,
  net_customer_delta_paise INTEGER NOT NULL DEFAULT 0,
  contractor_profit_impact_paise INTEGER NOT NULL DEFAULT 0, -- PRIVATE: stripped from customer DTO
  schedule_impact_days INTEGER NOT NULL DEFAULT 0,
  affected_workers_summary TEXT,
  settlement_notes TEXT,
  resulting_contract_version_id TEXT,
  superseded_by_cr_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, project_id, cr_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, contract_id) REFERENCES contracts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, base_contract_version_id) REFERENCES contract_versions(tenant_id, id),
  FOREIGN KEY (tenant_id, resulting_contract_version_id) REFERENCES contract_versions(tenant_id, id),
  FOREIGN KEY (tenant_id, superseded_by_cr_id) REFERENCES change_requests(tenant_id, id)
);
CREATE INDEX idx_cr_project_state ON change_requests(tenant_id, project_id, state);

CREATE TABLE change_request_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_request_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('add','modify','replace','cancel')),
  target_contract_item_ref TEXT,
  description TEXT NOT NULL,
  unit TEXT NOT NULL,
  delta_quantity_milli INTEGER NOT NULL,
  unit_rate_paise INTEGER NOT NULL,
  tax_bps INTEGER NOT NULL DEFAULT 0,
  net_line_delta_paise INTEGER NOT NULL,
  FOREIGN KEY (tenant_id, change_request_id) REFERENCES change_requests(tenant_id, id) ON DELETE CASCADE
);

-- APPEND-ONLY transition & clarification audit trail
CREATE TABLE change_request_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_request_id TEXT NOT NULL,
  from_state TEXT,
  to_state TEXT NOT NULL,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL,
  comment TEXT,
  snapshot_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, change_request_id) REFERENCES change_requests(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_cre_cr ON change_request_events(tenant_id, change_request_id, created_at);
```

---

## 5. Operations: Tasks, Dependencies, HiddenWorks, Labour, Materials

```sql
CREATE TABLE work_tasks (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  contract_version_id TEXT,
  title TEXT NOT NULL,
  title_kn TEXT,
  trade_type TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','blocked','in_progress','awaiting_inspection','completed','cancelled')),
  is_concealed_work INTEGER NOT NULL DEFAULT 0 CHECK (is_concealed_work IN (0,1)),
  inspection_required INTEGER NOT NULL DEFAULT 0 CHECK (inspection_required IN (0,1)),
  planned_start_date TEXT,
  planned_end_date TEXT,
  actual_completed_at TEXT,
  assigned_user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, contract_version_id) REFERENCES contract_versions(tenant_id, id)
);
CREATE INDEX idx_tasks_project ON work_tasks(tenant_id, project_id, status);
CREATE INDEX idx_tasks_assignee ON work_tasks(tenant_id, assigned_user_id, status);

CREATE TABLE task_dependencies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  predecessor_task_id TEXT NOT NULL,
  successor_task_id TEXT NOT NULL,
  dependency_type TEXT NOT NULL DEFAULT 'FS' CHECK (dependency_type IN ('FS','SS','FF')),
  requires_inspection_pass INTEGER NOT NULL DEFAULT 0 CHECK (requires_inspection_pass IN (0,1)),
  CHECK (predecessor_task_id <> successor_task_id),
  UNIQUE (tenant_id, predecessor_task_id, successor_task_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, predecessor_task_id) REFERENCES work_tasks(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, successor_task_id) REFERENCES work_tasks(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE task_overrides (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  dependency_id TEXT,
  reason TEXT NOT NULL,
  overridden_by_user_id TEXT NOT NULL REFERENCES users(id),
  overridden_by_role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, task_id) REFERENCES work_tasks(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, dependency_id) REFERENCES task_dependencies(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE inspections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  inspector_user_id TEXT NOT NULL REFERENCES users(id),
  qualification_note TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('passed','failed','conditional')),
  notes TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, task_id) REFERENCES work_tasks(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE hidden_work_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  task_id TEXT,
  category TEXT NOT NULL CHECK (category IN ('concealed_plumbing','concealed_electrical','reinforcement_steel','waterproofing','other')),
  zone_label TEXT NOT NULL, -- e.g., "Ground Floor Kitchen West Wall"
  notes TEXT,
  verified_by_user_id TEXT REFERENCES users(id),
  verified_at TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, task_id) REFERENCES work_tasks(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE materials (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  name_kn TEXT,
  unit TEXT NOT NULL,
  estimated_qty_milli INTEGER NOT NULL DEFAULT 0,
  current_stock_milli INTEGER NOT NULL DEFAULT 0,
  standard_unit_cost_paise INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE purchase_orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  supplier_user_id TEXT REFERENCES users(id),
  po_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','partially_delivered','delivered','cancelled')),
  total_paise INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, po_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_po_supplier ON purchase_orders(tenant_id, supplier_user_id, status);

CREATE TABLE purchase_order_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  purchase_order_id TEXT NOT NULL,
  material_id TEXT,
  description TEXT NOT NULL,
  unit TEXT NOT NULL,
  ordered_qty_milli INTEGER NOT NULL,
  delivered_qty_milli INTEGER NOT NULL DEFAULT 0,
  unit_rate_paise INTEGER NOT NULL,
  tax_bps INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL,
  FOREIGN KEY (tenant_id, purchase_order_id) REFERENCES purchase_orders(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, material_id) REFERENCES materials(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE material_movements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('receipt','issue','return','wastage_adjustment')),
  quantity_milli INTEGER NOT NULL,
  unit_cost_paise INTEGER NOT NULL DEFAULT 0,
  reference_po_id TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, material_id) REFERENCES materials(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, reference_po_id) REFERENCES purchase_orders(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE attendance_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  worker_user_id TEXT NOT NULL REFERENCES users(id),
  work_date TEXT NOT NULL, -- YYYY-MM-DD
  shift_units_milli INTEGER NOT NULL CHECK (shift_units_milli IN (500, 1000, 1500, 2000)), -- 0.5, 1.0, 1.5, 2.0 day
  daily_rate_snapshot_paise INTEGER NOT NULL CHECK (daily_rate_snapshot_paise >= 0),
  wage_accrued_paise INTEGER NOT NULL CHECK (wage_accrued_paise >= 0),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','voice_confirmed','offline_sync')),
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, project_id, worker_user_id, work_date),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE wage_ledgers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  worker_user_id TEXT NOT NULL REFERENCES users(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('accrual','payout','advance','adjustment')),
  amount_paise INTEGER NOT NULL,
  reference_attendance_id TEXT,
  notes TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, reference_attendance_id) REFERENCES attendance_logs(tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX idx_wage_worker ON wage_ledgers(tenant_id, project_id, worker_user_id);

CREATE TABLE subcontractor_bills (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  subcontractor_user_id TEXT NOT NULL REFERENCES users(id),
  bill_number TEXT NOT NULL,
  measurement_notes TEXT NOT NULL,
  claimed_paise INTEGER NOT NULL,
  approved_paise INTEGER,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','verified','approved','paid','disputed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_subcon_bills ON subcontractor_bills(tenant_id, project_id, subcontractor_user_id);
```

---

## 6. Financial Ledger, Media, VoiceOS, Passports, Audit & Sync Tables

```sql
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('material','labour','subcontractor','equipment','transport','demolition','permit','other')),
  description TEXT NOT NULL,
  vendor_name TEXT,
  supplier_user_id TEXT REFERENCES users(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  expense_date TEXT NOT NULL,
  payment_state TEXT NOT NULL DEFAULT 'paid' CHECK (payment_state IN ('paid','unpaid_liability')),
  receipt_media_id TEXT,
  voice_draft_id TEXT,
  approval_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (approval_status IN ('draft','confirmed','reversed')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_expenses_project_date ON expenses(tenant_id, project_id, expense_date);

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  contract_version_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  title TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft','issued','partially_paid','paid','void')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, invoice_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, contract_version_id) REFERENCES contract_versions(tenant_id, id)
);
CREATE INDEX idx_invoices_project ON invoices(tenant_id, project_id, status);

-- APPEND-ONLY customer payments, refunds, and ScopeLock credit notes
CREATE TABLE payment_transactions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  invoice_id TEXT,
  change_request_id TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('customer_payment','customer_refund','scopelock_credit')),
  method TEXT NOT NULL CHECK (method IN ('upi','bank_transfer','cheque','cash','credit_adjustment')),
  reference_no TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  received_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, change_request_id) REFERENCES change_requests(tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX idx_payments_project ON payment_transactions(tenant_id, project_id, received_at);

CREATE TABLE media_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  storage_driver TEXT NOT NULL DEFAULT 'deferred' CHECK (storage_driver IN ('deferred','r2','object_store')),
  storage_object_key TEXT, -- NULL while cloud media storage is deferred under ADR-002
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  linked_entity_type TEXT NOT NULL,
  linked_entity_id TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'tenant_internal' CHECK (visibility IN ('tenant_internal','customer_shared','passport_authorized')),
  retention_expires_at TEXT, -- used for transient voice clips
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (storage_driver, storage_object_key),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_media_entity ON media_assets(tenant_id, linked_entity_type, linked_entity_id);

CREATE TABLE voice_drafts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  locale TEXT NOT NULL CHECK (locale IN ('kn-IN','en-IN')),
  input_mode TEXT NOT NULL CHECK (input_mode IN ('browser_asr','audio_note_fallback')),
  transcript_text TEXT,
  parsed_intent_json TEXT NOT NULL DEFAULT '{}',
  audio_media_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending_confirmation' CHECK (status IN ('pending_confirmation','confirmed','discarded')),
  audio_delete_after TEXT NOT NULL, -- short retention policy
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, audio_media_id) REFERENCES media_assets(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE building_passports (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL UNIQUE,
  property_name TEXT NOT NULL,
  property_address TEXT NOT NULL,
  handover_status TEXT NOT NULL DEFAULT 'assembling' CHECK (handover_status IN ('assembling','ready','transferred')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE passport_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  passport_id TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('approved_plan','concealed_photo','inspection','warranty','material_spec','handover_doc','maintenance')),
  title TEXT NOT NULL,
  details_json TEXT NOT NULL,
  media_asset_id TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, passport_id) REFERENCES building_passports(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, media_asset_id) REFERENCES media_assets(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE passport_access_grants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  passport_id TEXT NOT NULL,
  grantee_user_id TEXT REFERENCES users(id),
  grantee_email TEXT,
  access_token_hash TEXT UNIQUE, -- authenticated/tokenized only, NEVER raw unauthenticated public QR
  scope TEXT NOT NULL CHECK (scope IN ('read_only','owner_transferred')),
  expires_at TEXT,
  revoked_at TEXT,
  granted_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, passport_id) REFERENCES building_passports(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  title_kn TEXT,
  body TEXT NOT NULL,
  body_kn TEXT,
  entity_type TEXT,
  entity_id TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notif_user ON notifications(tenant_id, user_id, read_at);

-- Exceptional Platform Admin Support Access (Time-boxed + Tenant-authorized)
CREATE TABLE support_access_grants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  granted_by_owner_id TEXT NOT NULL REFERENCES users(id),
  admin_user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('metadata_only','diagnostic_read')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

-- APPEND-ONLY TrustLedger
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL, -- 'platform' for platform-level events
  actor_user_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  details_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_tenant_time ON audit_logs(tenant_id, created_at);

CREATE TABLE idempotency_keys (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  client_mutation_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_sha256 TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (tenant_id, user_id, client_mutation_id, endpoint)
);
```

---

## 7. Phase 2 Authentication, Recovery & Atomic D1 Guard Tables (`0002_phase2_auth_and_guards.sql`)

To support passwordless FIDO2/WebAuthn passkeys (`ADR-013`) and guarantee strict single-use / optimistic-concurrency atomicity inside Cloudflare D1 `db.batch()` calls (`ADR-014`), migration `0002_phase2_auth_and_guards.sql` adds **7 application tables** (`46` total) and **7 `BEFORE INSERT ... RAISE(ABORT, ...)` triggers**:

- **Added Tables (7):**
  1. `webauthn_credentials` — Registered passkey credential IDs, SPKI public keys, counters, transports, device type, backup flags, and revocation timestamps.
  2. `auth_challenges` — Single-use WebAuthn ceremonies (`founder_bootstrap`, `registration`, `login`, `recovery_enroll`, `step_up_reauth`) bound to `expected_rp_id`, `expected_origin`, and short TTLs.
  3. `recovery_codes` — Salted SHA-256 hashes of 128-bit single-use backup codes per user.
  4. `auth_rate_limits` — Sliding-window IP/identity request counters inside D1.
  5. `platform_bootstrap_lock` — Singleton `id = 1` row ensuring one-time founder bootstrap can execute at most once.
  6. `token_consumptions` — Unique `(token_kind, token_id)` claim ledger inspected by `BEFORE INSERT` triggers so expired, revoked, or previously consumed challenges, invitations, and recovery codes physically abort the entire D1 batch.
  7. `entity_version_locks` — Unique `(entity_type, entity_id, version_number)` guard rows validated by triggers against `tenants.version`, `users.version`, and `projects.version` to abort stale optimistic updates atomically.
- **Trigger Guards (7):** `trg_consume_challenge_guard`, `trg_consume_invitation_guard`, `trg_consume_recovery_guard`, `trg_tenant_version_guard`, `trg_user_version_guard`, `trg_project_version_guard`, `trg_project_membership_tenant_guard`.

---

## 8. Phase 4 ScopeLock & ProfitGuard Schema Extensions (`0004_phase4_scopelock_profitguard.sql`)

To enforce atomic `customer_approved -> implemented` contract versioning, edit invalidation, unique material recovery deduplication, and double-count-free ProfitGuard budget/commitment tracking while preserving all existing Phase 2–3 tables and founder lock, additive migration `0004_phase4_scopelock_profitguard.sql` adds **4 application tables** (`56` application tables + `3` D1/SQLite internal metadata tables `d1_migrations`, `_cf_KV`, `sqlite_sequence` = **`59` total SQLite tables** on live D1; `55` -> `59`):

- **Expanded Existing Columns (`ALTER TABLE ADD COLUMN`):**
  - `change_requests`: `contractor_internal_cost_delta_paise`, `tax_basis_note`, `mixed_scope_approved`, `contractor_approved_by`, `contractor_approved_at`, `customer_approved_by`, `customer_approved_at`, `approved_snapshot_sha256`, `implementation_credit_payment_id`, `rebased_from_version_id`, `voice_draft_id`.
  - `change_request_items`: `estimated_internal_cost_delta_paise`, `item_notes`.
  - `payment_transactions`: `linked_contract_version_id`.
  - `expenses`: `commitment_id`.
- **Added Tables (4):**
  1. `change_request_material_recoveries` — Return/reuse/transfer/restocking credit rows per CR with unique index `idx_cr_mat_rec_unique_ref` on `(project_id, change_request_id, material_reference_key)`.
  2. `contract_implementation_locks` — Composite atomic concurrency lock (`UNIQUE (contract_id, base_contract_version_id)`) verified before inserting `contract_versions` `v+1`.
  3. `project_budgets` — Integer-paise baseline cost estimates (`original_estimated_cost_paise`), manual remaining overrides (`manual_remaining_uncommitted_paise`), and warning thresholds (`min_margin_warning_bps`, `variance_threshold_bps`) per project. Row presence (`budgetBaselineSource = 'confirmed_budget'`) explicitly distinguishes a confirmed `0` baseline from an unconfigured/absent estimate (`budgetRow === null && projects.estimated_cost_paise === 0`).
  4. `project_commitments` — Open vendor/subcontractor commitments (`original_committed_paise`, `incurred_consumed_paise`, `status`: `open` | `partially_incurred` | `fully_incurred` | `cancelled`, `version`) consumed atomically when linked expenses post or release on reversal.
- **Trigger Guards Added / Upgraded:** `trg_change_request_version_guard`, `trg_contract_impl_lock_stale_guard` (`CONTRACT_VERSION_STALE`), updated `trg_contract_immutable_guard` (blocking finalized contract amount/version mutation unless paired with a freshly inserted linked `contract_versions` row), `trg_change_request_events_no_update`, and `trg_change_request_events_no_delete`.

---

## 9. Phase 6 Planned Workforce Scheduling, Leave & Multi-Shift Schema Extensions

_(Planned additive expand-and-contract migration for Phase 6 — keeps existing Phase 3 `workers`, `attendance_logs`, and `wage_ledgers` records and `53` live staging tables intact while adding scheduling, leave, and cross-midnight shift capability.)_

- **`worker_availability`:** Weekly recurring availability windows + ad-hoc unavailability blocks keyed by `tenant_id`, `worker_profile_id` (or canonical linked `user_id` for cross-tenant conflict visibility without tenant data exposure), `start_utc`, `end_utc`.
- **`shift_assignments`:** `id`, `tenant_id`, `project_id`, `worker_profile_id`, `linked_user_id` (nullable canonical reference), `shift_type` (`morning` | `evening` | `night` | `overnight`), `scheduled_date`, `start_at_utc`, `end_at_utc`, `is_cross_midnight`, `rest_buffer_minutes`, `travel_buffer_minutes`, `allowances_policy_json` (configurable overtime/night allowance bps/paise; no invented statutory defaults), `replaces_assignment_id` (for replacement tracking), `transferred_from_project_id`, `status` (`scheduled` | `active` | `completed` | `cancelled` | `transferred`), `version`. Scheduled rows NEVER auto-accrue wages in `wage_ledgers`.
- **`schedule_conflict_locks`:** Concurrency-safe D1 atomic slot/bucket guard (`BEFORE INSERT ... RAISE(ABORT, 'SCHEDULE_CONFLICT')`) enforcing single-writer interval lock check across `start_at_utc..end_at_utc` plus configured rest/travel buffer so concurrent batch requests cannot double-book overlapping shifts or bypass conflict rules.
- **`leave_requests` & `site_holidays`:** Full-day/half-day/emergency absence leave requests (`paid_configured` | `unpaid`), approval/cancellation workflow + weekly/contractor-declared holidays per `tenant_id` (optional `project_id`).
- **`attendance_correction_requests`:** Worker/supervisor-submitted attendance/wage correction requests routed to `contractor_owner` / `contractor_manager` / `accountant` approval, posting delta entries in `wage_ledgers` against original `daily_rate_snapshot_paise`.
- **Reconciled Multi-Shift `attendance_logs` Constraint:** Expand-and-contract update adding nullable `shift_assignment_id` + `shift_slot` (`morning` | `evening` | `night` | `overnight` | `unscheduled`) so multiple non-overlapping shifts on one date are allowed per unique shift slot/assignment, while duplicate logging of the same shift or overlapping window still triggers `409 ATTENDANCE_DUPLICATE`.

---

## 10. Phase 5 ClientConnect, LeadConnect & Founder Brand Schema Extensions (`0005_phase5_clientconnect_leadconnect.sql`)

Additive, non-destructive migration `0005_phase5_clientconnect_leadconnect.sql` expands **existing tables** cleanly while adding **4 new application tables** (`60` total application tables + `3` D1/SQLite internal tables `d1_migrations`, `_cf_KV`, `sqlite_sequence` = **`63` total SQLite tables** on D1) and **1 new single-conversion database trigger** (`trg_lead_single_conversion`):

- **Expanded Existing Columns & Uniqueness Guards (`ALTER TABLE`):**
  - `invitations`: `customer_id TEXT` (optional FK binding to `customers(id)` for directory linkage without unverified auto-merging).
  - `project_memberships`: `status` (`active` | `revoked`), `revoked_at`, `revoked_by` + index `idx_pm_tenant_proj_status` so revoked homeowners lose access immediately without breaking historical audit rows.
  - `quotations`: `decision_note`, `accepted_snapshot_sha256`, `approved_by_user_id`, `approved_at`, `rejected_by_user_id`, `rejected_at`, `clarification_requested_at`, `converted_contract_id`.
  - `contracts`: unique partial index `idx_contracts_unique_accepted_quote` on `(tenant_id, source_quotation_id)` WHERE `source_quotation_id IS NOT NULL` preventing double conversion from one quotation.
  - `invoices`: `contract_version_id`, `milestone_id`, `title`, `description`, `tax_bps`, `tax_paise`, `notes`, `variance_override_note`, `cancelled_at`, `cancel_reason`.
  - `payment_transactions`: `reported_by_role` (`contractor` | `customer` | `accountant`).
  - `media_assets`: `visibility` (`internal_only` | `customer_shared`), `captured_at`, `revoked_at` (with live R2 storage still deferred under `STORAGE_MODE = 'deferred'`).
  - `notifications`: `title_kn`, `body_kn`, `dedup_key` + unique index `idx_notifications_dedup` on `(tenant_id, user_id, dedup_key)` WHERE `dedup_key IS NOT NULL`.
  - `leads`: `workflow_status` (`new` | `contacted` | `under_discussion` | `quoted` | `converted` | `closed_unsuccessful` | `spam` | `archived`), `preferred_contact_method`, `requested_service`, `budget_range_label`, `preferred_start_period`, `follow_up_notes`, `consent_granted`, `quotation_id`, `conversion_mutation_id`, `converted_at`, `converted_by`, `version`, `updated_at` + unique `idx_leads_conversion_idem` + trigger `trg_lead_single_conversion`.
- **Added Tables (4):**
  1. `project_updates` (`#57`) — Homeowner progress reports with explicit draft/published/corrected/withdrawn lifecycle (`internal_private_notes` strictly isolated on contractor endpoints).
  2. `project_clarifications` (`#58`) — Project-scoped homeowner <-> contractor Q&A threads attached to project, quotation, contract, CR, update, or invoice targets.
  3. `tenant_public_profiles` (`#59`) — Contractor-controlled public LeadConnect profile (`slug`, `is_published`, services, service areas, optional contact/portfolio), unpublished (`0`) by default.
  4. `founder_brand_config` (`#60`) — Singleton attribution record (`id = 'primary'`, `is_bio_published = 0`, `is_photo_published = 0`) gating detailed biography/portrait behind Founder step-up authentication.

---

## 11. Phase 5.1 Document Studio, Competitive Bids, Showcase & Monitoring Extensions (`0006_phase5_extensions.sql`)

Strictly additive migration `0006_phase5_extensions.sql` expands existing Phase 3–5 tables and adds **3 new application tables** (`63` total app tables + `3` D1 metadata tables = **`66` total SQLite tables**) + **2 immutability/single-conversion triggers**:

- **Expanded Existing Columns (`ALTER TABLE`):**
  - `quotations` & `contracts`: `template_id`, `template_snapshot_json` (frozen styling/letterhead metadata captured at submission/issuance so later template edits never mutate historical commercial documents).
  - `project_updates`: `planned_work_qty_milli`, `reported_completed_qty_milli`, `remaining_work_qty_milli`, `qty_unit`, `material_shortage_note`, `equipment_issue_note`, `progress_claim_kind` (`contractor_reported` | `supervisor_verified`).
  - `tenant_public_profiles`: `testimonials_json` (explicitly consent-checked public client quotes).
- **Added Tables (3):**
  1. `document_templates` (`#61`) — Declarative letterhead, preset (`imperial_noir_paper` | `classic_ledger` | `minimal_bilingual`), validated `#RRGGBB` accent color, GSTIN/registration/contact fields, default terms, and non-binding print signature label (zero executable HTML/JS).
  2. `competitive_quotes` (`#62`) — Standalone tenders/bids (`labour_only` | `material_inclusive` | `item_rate` | `lump_sum` | `budgetary_estimate` | `boq_tender`) requiring zero active project/customer; tracks 9-state pipeline (`draft`..`expired`), private internal cost/contingency/below-cost calculation, revision branching (`parent_bid_id`), `submitted_snapshot_sha256`, and `converted_project_id`.
  3. `competitive_quote_items` (`#63`) — Line-item quantities (`*_milli`), customer rates (`*_paise`), and private estimated cost rates (`estimated_cost_rate_paise`, stripped from client projections).
- **Trigger Guards Added:** `trg_comp_bid_immutable_after_submit` (blocks edits to finalized bids outside explicit `revision`/`status`/`win_conversion` transitions) and `trg_comp_bid_single_conversion` (guarantees one atomic conversion per `won` bid).
- **Planned Phases 9–11 Founder Impact Analytics & Consent Case Study Tables _(Spec Only — Not Created Yet)_:** Future `founder_impact_case_studies` (consenting tenant, approved scope summary, `purpose`, `audience`, `retention_until`, `withdrawn_at` — strictly separate from `support_access_grants` and containing zero private contractor ledger/worker wage rows).
