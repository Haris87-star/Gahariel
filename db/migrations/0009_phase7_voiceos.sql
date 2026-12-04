-- Phase 7: Application-Wide Performance Indexes & Nirmaan VoiceOS (Kannada & English)
-- Preserves existing voice_drafts rows and extends schema additively.

-- 1. Targeted Composite D1 Indexes for Hot Contractor & Workforce Queries
CREATE INDEX IF NOT EXISTS idx_projects_tenant_status_updated
  ON projects (tenant_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workers_tenant_status_name
  ON workers (tenant_id, status, display_name);

CREATE INDEX IF NOT EXISTS idx_expenses_tenant_project_date
  ON expenses (tenant_id, project_id, expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_payment_tx_tenant_project_date
  ON payment_transactions (tenant_id, project_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_shift_assign_tenant_date
  ON shift_assignments (tenant_id, scheduled_date, worker_id);

CREATE INDEX IF NOT EXISTS idx_materials_tenant_project_name
  ON materials (tenant_id, project_id, name);

-- 2. Extend voice_drafts for Phase 7 VoiceOS Draft -> Review/Edit -> Confirm Lifecycle
ALTER TABLE voice_drafts ADD COLUMN ambiguity_flags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE voice_drafts ADD COLUMN confirmation_summary_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE voice_drafts ADD COLUMN client_mutation_id TEXT;
ALTER TABLE voice_drafts ADD COLUMN executed_entity_type TEXT;
ALTER TABLE voice_drafts ADD COLUMN executed_entity_id TEXT;
ALTER TABLE voice_drafts ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE voice_drafts ADD COLUMN expires_at TEXT;
ALTER TABLE voice_drafts ADD COLUMN confirmed_at TEXT;
ALTER TABLE voice_drafts ADD COLUMN cancelled_at TEXT;
ALTER TABLE voice_drafts ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_voice_drafts_tenant_status_created
  ON voice_drafts (tenant_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_voice_drafts_tenant_client_mut
  ON voice_drafts (tenant_id, client_mutation_id)
  WHERE client_mutation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS voice_draft_execution_locks (
  draft_id TEXT PRIMARY KEY,
  executed_at TEXT NOT NULL
);
