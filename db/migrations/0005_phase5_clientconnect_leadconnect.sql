-- Nirmaan Nexus Migration 0005: Phase 5 ClientConnect, LeadConnect & Gated Founder Attribution
-- Strictly additive & non-destructive migration (56 -> 60 application tables + 3 SQLite/D1 metadata tables = 63 total).
-- Preserves all Phase 1-4 tables, founder credentials, bootstrap lock, tenants, and financial records.

PRAGMA foreign_keys = ON;

-- 1. Customer Directory <-> Invitation & Audited Project Membership Lifecycle
ALTER TABLE invitations ADD COLUMN customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL;
CREATE INDEX idx_invitations_customer ON invitations(tenant_id, customer_id) WHERE customer_id IS NOT NULL;

ALTER TABLE project_memberships ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked'));
ALTER TABLE project_memberships ADD COLUMN revoked_at TEXT;
ALTER TABLE project_memberships ADD COLUMN revoked_by TEXT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_pm_active_lookup ON project_memberships(tenant_id, user_id, project_id, status);

-- 2. Quotation Customer Decision Provenance & Duplicate Contract Prevention
ALTER TABLE quotations ADD COLUMN rejected_by_user_id TEXT REFERENCES users(id);
ALTER TABLE quotations ADD COLUMN rejected_at TEXT;
ALTER TABLE quotations ADD COLUMN decision_note TEXT;
ALTER TABLE quotations ADD COLUMN accepted_snapshot_sha256 TEXT;
ALTER TABLE quotations ADD COLUMN converted_contract_id TEXT;
ALTER TABLE quotations ADD COLUMN clarification_requested_at TEXT;

CREATE UNIQUE INDEX idx_contracts_unique_accepted_quote
  ON contracts(tenant_id, source_quotation_id)
  WHERE source_quotation_id IS NOT NULL AND contract_stage <> 'superseded';

-- 3. Media Assets Customer Metadata Boundary (R2 still deferred under STORAGE_MODE='deferred')
ALTER TABLE media_assets ADD COLUMN description TEXT;
ALTER TABLE media_assets ADD COLUMN captured_at TEXT;
ALTER TABLE media_assets ADD COLUMN milestone_id TEXT;
ALTER TABLE media_assets ADD COLUMN revoked_at TEXT;

-- 4. Stage-Wise Construction Payment Requests (invoices) & Customer Payment Reporting
ALTER TABLE invoices ADD COLUMN milestone_id TEXT;
ALTER TABLE invoices ADD COLUMN description TEXT;
ALTER TABLE invoices ADD COLUMN tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0 AND tax_bps <= 10000);
ALTER TABLE invoices ADD COLUMN notes TEXT;
ALTER TABLE invoices ADD COLUMN variance_override_note TEXT;
ALTER TABLE invoices ADD COLUMN issued_at TEXT;
ALTER TABLE invoices ADD COLUMN cancelled_at TEXT;
ALTER TABLE invoices ADD COLUMN cancel_reason TEXT;
ALTER TABLE invoices ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE invoices ADD COLUMN updated_at TEXT;

ALTER TABLE payment_transactions ADD COLUMN reported_by_role TEXT NOT NULL DEFAULT 'contractor' CHECK (reported_by_role IN ('contractor','customer'));
CREATE INDEX idx_payments_ref_lookup ON payment_transactions(tenant_id, project_id, reference_no) WHERE reference_no IS NOT NULL;

-- 5. Localized Notification Centre & Idempotent Replay Deduplication
ALTER TABLE notifications ADD COLUMN project_id TEXT;
ALTER TABLE notifications ADD COLUMN event_key TEXT;
ALTER TABLE notifications ADD COLUMN params_json TEXT;
ALTER TABLE notifications ADD COLUMN dedup_key TEXT;
CREATE UNIQUE INDEX idx_notifications_dedup ON notifications(tenant_id, user_id, dedup_key) WHERE dedup_key IS NOT NULL;

-- 6. LeadConnect Extended Enquiry Workflow & Idempotent Conversion Guard
ALTER TABLE leads ADD COLUMN preferred_contact_method TEXT NOT NULL DEFAULT 'phone' CHECK (preferred_contact_method IN ('phone','email','whatsapp'));
ALTER TABLE leads ADD COLUMN requested_service TEXT;
ALTER TABLE leads ADD COLUMN budget_range_label TEXT;
ALTER TABLE leads ADD COLUMN preferred_start_period TEXT;
ALTER TABLE leads ADD COLUMN consent_granted INTEGER NOT NULL DEFAULT 1 CHECK (consent_granted IN (0,1));
ALTER TABLE leads ADD COLUMN follow_up_notes TEXT;
ALTER TABLE leads ADD COLUMN customer_id TEXT;
ALTER TABLE leads ADD COLUMN quotation_id TEXT;
ALTER TABLE leads ADD COLUMN conversion_idempotency_key TEXT;
ALTER TABLE leads ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'new' CHECK (
  workflow_status IN ('new','contacted','under_discussion','quoted','converted','closed_unsuccessful','spam','archived')
);
ALTER TABLE leads ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX idx_leads_conversion_idem ON leads(tenant_id, conversion_idempotency_key) WHERE conversion_idempotency_key IS NOT NULL;

-- 7. Table #57: Daily Construction Progress Updates (Draft -> Published -> Corrected / Withdrawn)
CREATE TABLE project_updates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  update_date TEXT NOT NULL,
  title TEXT NOT NULL,
  work_completed TEXT NOT NULL,
  current_activity TEXT NOT NULL,
  upcoming_work TEXT,
  delays_or_issues TEXT,
  decisions_required TEXT,
  customer_notes TEXT,
  internal_private_notes TEXT,
  milestone_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','corrected','withdrawn')),
  published_by TEXT REFERENCES users(id),
  published_at TEXT,
  withdrawn_reason TEXT,
  supersedes_update_id TEXT,
  voice_draft_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_project_updates_scope ON project_updates(tenant_id, project_id, status, update_date DESC);

-- 8. Table #58: Structured Project Clarifications & Client Communication
CREATE TABLE project_clarifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('quotation','change_request','invoice','project_update','milestone','general')),
  target_id TEXT,
  author_user_id TEXT NOT NULL REFERENCES users(id),
  author_role TEXT NOT NULL,
  message_text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_clarifications_project ON project_clarifications(tenant_id, project_id, created_at DESC);

-- 9. Table #59: LeadConnect Configurable Public Contractor Business Profiles
CREATE TABLE tenant_public_profiles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0,1)),
  business_display_name TEXT NOT NULL,
  description_en TEXT NOT NULL,
  description_kn TEXT,
  services_json TEXT NOT NULL DEFAULT '[]',
  service_areas_json TEXT NOT NULL DEFAULT '[]',
  public_phone TEXT,
  public_email TEXT,
  whatsapp_number TEXT,
  languages_json TEXT NOT NULL DEFAULT '["kn","en"]',
  operating_hours TEXT,
  portfolio_items_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_public_profiles_slug ON tenant_public_profiles(slug, is_published);

-- 10. Table #60: Isolated Non-Auth Founder & Vision Public Attribution Configuration
-- Strictly separate from users/credentials/platform_bootstrap_lock; story & photo default unpublished (0).
CREATE TABLE founder_brand_config (
  id TEXT PRIMARY KEY CHECK (id = 'primary'),
  founder_name TEXT NOT NULL DEFAULT 'Harish P.',
  designation_en TEXT NOT NULL DEFAULT 'Founder & Technopreneur',
  designation_kn TEXT NOT NULL DEFAULT 'ಸ್ಥಾಪಕರು ಮತ್ತು ತಂತ್ರಜ್ಞಾನ ಉದ್ಯಮಿ',
  education_en TEXT NOT NULL DEFAULT 'Computer Science & Engineering',
  education_kn TEXT NOT NULL DEFAULT 'ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್',
  origin_summary_en TEXT NOT NULL DEFAULT 'Built to help field construction contractors and families collaborate with transparency, financial accuracy, and Kannada-first dignity.',
  origin_summary_kn TEXT NOT NULL DEFAULT 'ಕ್ಷೇತ್ರ ನಿರ್ಮಾಣ ಗುತ್ತಿಗೆದಾರರು ಮತ್ತು ಕುಟುಂಬಗಳು ಪಾರದರ್ಶಕತೆ, ನಿಖರ ಲೆಕ್ಕ ಮತ್ತು ಕನ್ನಡ-ಮೊದಲ ಗೌರವದೊಂದಿಗೆ ಕೆಲಸ ಮಾಡಲು ನಿರ್ಮಿಸಲಾಗಿದೆ.',
  mission_en TEXT NOT NULL DEFAULT 'Maximum backend integrity with zero clutter for every construction site.',
  mission_kn TEXT NOT NULL DEFAULT 'ಪ್ರತಿ ನಿರ್ಮಾಣ ಸೈಟ್‌ಗೂ ಗೊಂದಲವಿಲ್ಲದ ಸರಳತೆ ಮತ್ತು ನಿಖರ ಲೆಕ್ಕ.',
  approved_biography_en TEXT,
  approved_biography_kn TEXT,
  approved_photo_url TEXT,
  linkedin_url TEXT,
  github_url TEXT,
  is_bio_published INTEGER NOT NULL DEFAULT 0 CHECK (is_bio_published IN (0,1)),
  is_photo_published INTEGER NOT NULL DEFAULT 0 CHECK (is_photo_published IN (0,1)),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO founder_brand_config (id, updated_at)
VALUES ('primary', '2026-12-03T00:00:00.000Z');

-- Atomic single-conversion SQLite guard for LeadConnect
CREATE TRIGGER trg_lead_single_conversion
BEFORE UPDATE ON leads
WHEN OLD.workflow_status = 'converted' AND NEW.workflow_status = 'converted'
BEGIN
  SELECT RAISE(ABORT, 'LEAD_ALREADY_CONVERTED');
END;
