-- Phase 11: Permanent Building Identity, Project Lifecycle States, Handover & Warranty/Defect Records
-- Strictly additive migration preserving all existing staging records, passkeys, and D1 constraints.

CREATE TABLE IF NOT EXISTS buildings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id TEXT,
  building_name TEXT NOT NULL,
  building_name_kn TEXT,
  address_text TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  passport_id TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, passport_id) REFERENCES building_passports(tenant_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_buildings_tenant_customer
  ON buildings(tenant_id, customer_id, created_at DESC);

ALTER TABLE projects ADD COLUMN building_id TEXT;
ALTER TABLE projects ADD COLUMN engagement_category TEXT NOT NULL DEFAULT 'new_construction'
  CHECK (engagement_category IN (
    'new_construction',
    'additional_construction',
    'expansion_floor',
    'renovation',
    'repairs',
    'maintenance',
    'warranty_work',
    'defect_correction'
  ));
ALTER TABLE projects ADD COLUMN parent_project_id TEXT;
ALTER TABLE projects ADD COLUMN construction_completed_at TEXT;
ALTER TABLE projects ADD COLUMN construction_completed_by TEXT REFERENCES users(id);
ALTER TABLE projects ADD COLUMN handover_status TEXT NOT NULL DEFAULT 'not_started'
  CHECK (handover_status IN ('not_started', 'contractor_reported', 'customer_acknowledged'));
ALTER TABLE projects ADD COLUMN handover_reported_at TEXT;
ALTER TABLE projects ADD COLUMN handover_reported_by TEXT REFERENCES users(id);
ALTER TABLE projects ADD COLUMN handover_acknowledged_at TEXT;
ALTER TABLE projects ADD COLUMN handover_acknowledged_by TEXT REFERENCES users(id);
ALTER TABLE projects ADD COLUMN financial_closure_status TEXT NOT NULL DEFAULT 'open'
  CHECK (financial_closure_status IN ('open', 'partially_settled', 'closed'));
ALTER TABLE projects ADD COLUMN financial_closed_at TEXT;
ALTER TABLE projects ADD COLUMN financial_closed_by TEXT REFERENCES users(id);
ALTER TABLE projects ADD COLUMN completion_notes TEXT;

CREATE INDEX IF NOT EXISTS idx_projects_building
  ON projects(tenant_id, building_id, created_at DESC);

CREATE TABLE IF NOT EXISTS warranty_defect_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  building_id TEXT,
  record_kind TEXT NOT NULL CHECK (record_kind IN (
    'warranty_obligation',
    'contractor_defect_correction',
    'partially_chargeable_repair'
  )),
  description TEXT NOT NULL,
  customer_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (customer_charge_paise >= 0),
  contractor_cost_paise INTEGER NOT NULL CHECK (contractor_cost_paise >= 0),
  expense_id TEXT,
  recorded_date TEXT NOT NULL,
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, building_id) REFERENCES buildings(tenant_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_warranty_defect_project
  ON warranty_defect_records(tenant_id, project_id, recorded_date DESC);
