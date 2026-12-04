-- Phase 8: Dependency Intelligence, HiddenWorks, BuildingLife & Secure Media Foundations

-- 1. Atomic Project Graph Revision Locks (prevents concurrent DAG cycle races)
ALTER TABLE projects ADD COLUMN graph_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS project_graph_version_locks (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  graph_version INTEGER NOT NULL,
  locked_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, project_id, graph_version)
);

-- 2. Extend SiteSync work_tasks
ALTER TABLE work_tasks ADD COLUMN nickname TEXT;
ALTER TABLE work_tasks ADD COLUMN nickname_kn TEXT;
ALTER TABLE work_tasks ADD COLUMN location_label TEXT;
ALTER TABLE work_tasks ADD COLUMN planned_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (planned_qty_milli >= 0);
ALTER TABLE work_tasks ADD COLUMN reported_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (reported_qty_milli >= 0);
ALTER TABLE work_tasks ADD COLUMN verified_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (verified_qty_milli >= 0);
ALTER TABLE work_tasks ADD COLUMN qty_unit TEXT;
ALTER TABLE work_tasks ADD COLUMN assigned_worker_id TEXT;
ALTER TABLE work_tasks ADD COLUMN notes TEXT;
ALTER TABLE work_tasks ADD COLUMN blocker_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_work_tasks_tenant_project_status
  ON work_tasks (tenant_id, project_id, status);

-- 3. Extend task_dependencies & task_overrides
ALTER TABLE task_dependencies ADD COLUMN created_by TEXT;
ALTER TABLE task_dependencies ADD COLUMN created_at TEXT;

CREATE INDEX IF NOT EXISTS idx_task_deps_tenant_project
  ON task_dependencies (tenant_id, project_id, predecessor_task_id, successor_task_id);

ALTER TABLE task_overrides ADD COLUMN graph_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE task_overrides ADD COLUMN task_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE task_overrides ADD COLUMN revoked_at TEXT;
ALTER TABLE task_overrides ADD COLUMN revoked_by TEXT;
ALTER TABLE task_overrides ADD COLUMN revocation_reason TEXT;

-- 4. Extend inspections (revisions, checklists, linked hidden-work & media)
ALTER TABLE inspections ADD COLUMN inspection_type TEXT NOT NULL DEFAULT 'general';
ALTER TABLE inspections ADD COLUMN checklist_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE inspections ADD COLUMN defects_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE inspections ADD COLUMN inspected_at TEXT;
ALTER TABLE inspections ADD COLUMN supersedes_inspection_id TEXT;
ALTER TABLE inspections ADD COLUMN is_superseded INTEGER NOT NULL DEFAULT 0 CHECK (is_superseded IN (0,1));
ALTER TABLE inspections ADD COLUMN hidden_work_record_id TEXT;
ALTER TABLE inspections ADD COLUMN media_asset_id TEXT;

CREATE INDEX IF NOT EXISTS idx_inspections_tenant_task
  ON inspections (tenant_id, task_id, is_superseded, created_at DESC);

-- 5. Extend hidden_work_records (spatial labels, provenance, revisions)
ALTER TABLE hidden_work_records ADD COLUMN floor_label TEXT;
ALTER TABLE hidden_work_records ADD COLUMN room_label TEXT;
ALTER TABLE hidden_work_records ADD COLUMN surface_label TEXT;
ALTER TABLE hidden_work_records ADD COLUMN provenance_status TEXT NOT NULL DEFAULT 'contractor_recorded'
  CHECK (provenance_status IN ('worker_reported','supervisor_reported','contractor_recorded','human_verified','superseded'));
ALTER TABLE hidden_work_records ADD COLUMN inspection_id TEXT;
ALTER TABLE hidden_work_records ADD COLUMN media_asset_id TEXT;
ALTER TABLE hidden_work_records ADD COLUMN supersedes_record_id TEXT;
ALTER TABLE hidden_work_records ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE hidden_work_records ADD COLUMN updated_at TEXT;

CREATE INDEX IF NOT EXISTS idx_hidden_works_tenant_project
  ON hidden_work_records (tenant_id, project_id, created_at DESC);

-- 6. Extend building_passports & passport_entries
ALTER TABLE building_passports ADD COLUMN overview TEXT;
ALTER TABLE building_passports ADD COLUMN handover_checklist_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE building_passports ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE building_passports ADD COLUMN transferred_at TEXT;
ALTER TABLE building_passports ADD COLUMN transferred_by TEXT;

ALTER TABLE passport_entries ADD COLUMN source_record_type TEXT;
ALTER TABLE passport_entries ADD COLUMN source_record_id TEXT;
ALTER TABLE passport_entries ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE passport_entries ADD COLUMN area_label TEXT;
ALTER TABLE passport_entries ADD COLUMN provenance_label TEXT;
ALTER TABLE passport_entries ADD COLUMN visibility TEXT NOT NULL DEFAULT 'passport_authorized'
  CHECK (visibility IN ('internal_only','passport_authorized','customer_published'));
ALTER TABLE passport_entries ADD COLUMN supersedes_entry_id TEXT;

CREATE INDEX IF NOT EXISTS idx_passport_entries_tenant_passport
  ON passport_entries (tenant_id, passport_id, created_at DESC);

-- 7. Passport Warranties & Maintenance Records
CREATE TABLE IF NOT EXISTS passport_warranties (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  passport_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  brand TEXT,
  model_no TEXT,
  installation_date TEXT,
  warranty_start_date TEXT,
  warranty_end_date TEXT,
  provider_name TEXT,
  provider_contact TEXT,
  warranty_source TEXT NOT NULL DEFAULT 'manually_reported'
    CHECK (warranty_source IN ('manufacturer','contractor','manually_reported','unverified')),
  conditions_text TEXT,
  maintenance_interval_days INTEGER CHECK (maintenance_interval_days IS NULL OR maintenance_interval_days > 0),
  last_maintenance_date TEXT,
  media_asset_id TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, passport_id) REFERENCES building_passports(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_passport_warranties_tenant_passport
  ON passport_warranties (tenant_id, passport_id);

-- 8. Extend media_assets (EXIF stripping, consent, revocation)
ALTER TABLE media_assets ADD COLUMN exif_stripped INTEGER NOT NULL DEFAULT 0 CHECK (exif_stripped IN (0,1));
ALTER TABLE media_assets ADD COLUMN consent_recorded INTEGER NOT NULL DEFAULT 0 CHECK (consent_recorded IN (0,1));
ALTER TABLE media_assets ADD COLUMN consent_purpose TEXT;

-- 9. Configurable Construction Task & Dependency Templates
CREATE TABLE IF NOT EXISTS task_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_kn TEXT,
  category TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 10. Receipt OCR Draft-Only Interface (disabled/deferred while STORAGE_MODE = deferred)
CREATE TABLE IF NOT EXISTS ocr_drafts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  media_asset_id TEXT,
  adapter_status TEXT NOT NULL DEFAULT 'disabled_deferred',
  extracted_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'unconfirmed_draft' CHECK (status IN ('unconfirmed_draft','confirmed','discarded')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
