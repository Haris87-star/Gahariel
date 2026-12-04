-- Nirmaan Nexus Migration 0006: Phase 5 Directives Extensions
-- Strictly additive & non-destructive migration (60 -> 63 application tables + 3 SQLite/D1 internal tables = 66 total).
-- Adds Document Studio reusable templates, Standalone Competitive Quotations & Bids,
-- and Remote Site Monitoring daily planned/completed/remaining & issue reporting fields.

PRAGMA foreign_keys = ON;

-- 1. Table #61: Tenant-Scoped Declarative Branded Document Templates (Zero executable HTML/JS)
CREATE TABLE document_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'all' CHECK (doc_type IN ('all','quotation','competitive_bid','agreement','payment_request')),
  preset_key TEXT NOT NULL DEFAULT 'imperial_noir_paper' CHECK (preset_key IN ('imperial_noir_paper','classic_ledger','minimal_bilingual')),
  accent_hex TEXT NOT NULL DEFAULT '#6E522B',
  font_pair TEXT NOT NULL DEFAULT 'editorial_serif' CHECK (font_pair IN ('editorial_serif','clean_sans')),
  business_display_name TEXT,
  header_tagline_en TEXT,
  header_tagline_kn TEXT,
  gstin_label TEXT,
  registration_no TEXT,
  contact_line TEXT,
  number_prefix TEXT,
  footer_terms_en TEXT,
  footer_terms_kn TEXT,
  payment_terms_text TEXT,
  show_signature_block INTEGER NOT NULL DEFAULT 1 CHECK (show_signature_block IN (0,1)),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_doc_templates_tenant ON document_templates(tenant_id, doc_type, is_default DESC);

-- Preserve template link & immutable rendered header snapshot on standard quotations & contracts
ALTER TABLE quotations ADD COLUMN template_id TEXT;
ALTER TABLE quotations ADD COLUMN template_snapshot_json TEXT;
ALTER TABLE contracts ADD COLUMN template_id TEXT;
ALTER TABLE contracts ADD COLUMN template_snapshot_json TEXT;

-- 2. Table #62: Standalone Competitive Quotations, Tenders & Pre-Project Bids
-- Never creates active projects, contracts, receivables, or worker liabilities until explicitly won & converted.
CREATE TABLE competitive_quotes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_number TEXT NOT NULL,
  revision_number INTEGER NOT NULL DEFAULT 1,
  parent_bid_id TEXT,
  lead_id TEXT,
  customer_id TEXT,
  template_id TEXT,
  template_snapshot_json TEXT,
  opportunity_title TEXT NOT NULL,
  prospect_name TEXT NOT NULL,
  prospect_contact TEXT,
  site_location TEXT,
  external_tender_ref TEXT,
  bid_type TEXT NOT NULL DEFAULT 'item_rate' CHECK (
    bid_type IN ('labour_only','material_inclusive','item_rate','lump_sum','budgetary_estimate','boq_tender')
  ),
  document_language TEXT NOT NULL DEFAULT 'en' CHECK (document_language IN ('en','kn')),
  lifecycle_status TEXT NOT NULL DEFAULT 'draft' CHECK (
    lifecycle_status IN ('draft','prepared','submitted','shortlisted','negotiation','won','unsuccessful','withdrawn','expired')
  ),
  submission_deadline TEXT,
  valid_until TEXT,
  work_description TEXT NOT NULL,
  contingency_paise INTEGER NOT NULL DEFAULT 0 CHECK (contingency_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_mode TEXT NOT NULL DEFAULT 'none' CHECK (tax_mode IN ('none','exclusive_flat','exclusive_itemized')),
  tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0 AND tax_bps <= 10000),
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  estimated_internal_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (estimated_internal_cost_paise >= 0),
  break_even_paise INTEGER NOT NULL DEFAULT 0 CHECK (break_even_paise >= 0),
  estimated_margin_paise INTEGER NOT NULL DEFAULT 0,
  estimated_margin_bps INTEGER NOT NULL DEFAULT 0,
  is_below_cost INTEGER NOT NULL DEFAULT 0 CHECK (is_below_cost IN (0,1)),
  terms_exclusions TEXT,
  notes TEXT,
  submitted_snapshot_sha256 TEXT,
  submitted_at TEXT,
  outcome_reason TEXT,
  won_converted_project_id TEXT,
  won_converted_quotation_id TEXT,
  won_converted_customer_id TEXT,
  conversion_idempotency_key TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, bid_number, revision_number),
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_comp_quotes_tenant_status ON competitive_quotes(tenant_id, lifecycle_status, updated_at DESC);
CREATE UNIQUE INDEX idx_comp_quotes_conv_idem
  ON competitive_quotes(tenant_id, conversion_idempotency_key)
  WHERE conversion_idempotency_key IS NOT NULL;

-- 3. Table #63: Line Items for Standalone Competitive Quotations & BOQ Bids
CREATE TABLE competitive_quote_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  competitive_quote_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  category TEXT NOT NULL DEFAULT 'civil',
  description TEXT NOT NULL,
  description_kn TEXT,
  unit TEXT NOT NULL DEFAULT 'sqft',
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli >= 0),
  unit_rate_paise INTEGER NOT NULL CHECK (unit_rate_paise >= 0),
  estimated_cost_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost_rate_paise >= 0),
  tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0 AND tax_bps <= 10000),
  line_subtotal_paise INTEGER NOT NULL,
  line_tax_paise INTEGER NOT NULL,
  line_total_paise INTEGER NOT NULL,
  FOREIGN KEY (tenant_id, competitive_quote_id) REFERENCES competitive_quotes(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_cqi_bid ON competitive_quote_items(tenant_id, competitive_quote_id, sort_order);

-- Prevent silent post-submission financial/scope alteration on competitive bids
CREATE TRIGGER trg_comp_bid_immutable_after_submit
BEFORE UPDATE ON competitive_quotes
WHEN OLD.lifecycle_status IN ('submitted','shortlisted','negotiation','won','unsuccessful','withdrawn','expired')
  AND (
    NEW.subtotal_paise <> OLD.subtotal_paise
    OR NEW.tax_paise <> OLD.tax_paise
    OR NEW.total_paise <> OLD.total_paise
    OR NEW.estimated_internal_cost_paise <> OLD.estimated_internal_cost_paise
    OR NEW.work_description <> OLD.work_description
    OR IFNULL(NEW.terms_exclusions, '') <> IFNULL(OLD.terms_exclusions, '')
  )
BEGIN
  SELECT RAISE(ABORT, 'COMPETITIVE_BID_IMMUTABLE_AFTER_SUBMIT');
END;

-- Prevent duplicate project/quotation creation from one won bid
CREATE TRIGGER trg_comp_bid_single_conversion
BEFORE UPDATE ON competitive_quotes
WHEN OLD.won_converted_project_id IS NOT NULL
  AND (
    NEW.won_converted_project_id IS NULL
    OR NEW.won_converted_project_id <> OLD.won_converted_project_id
  )
BEGIN
  SELECT RAISE(ABORT, 'COMPETITIVE_BID_ALREADY_CONVERTED');
END;

-- 4. Remote Site Monitoring Extensions on project_updates (Reported vs Supervisor-Verified, Quantities & Shortages)
ALTER TABLE project_updates ADD COLUMN planned_work_qty_milli INTEGER CHECK (planned_work_qty_milli IS NULL OR planned_work_qty_milli >= 0);
ALTER TABLE project_updates ADD COLUMN reported_completed_qty_milli INTEGER CHECK (reported_completed_qty_milli IS NULL OR reported_completed_qty_milli >= 0);
ALTER TABLE project_updates ADD COLUMN remaining_work_qty_milli INTEGER CHECK (remaining_work_qty_milli IS NULL OR remaining_work_qty_milli >= 0);
ALTER TABLE project_updates ADD COLUMN qty_unit TEXT;
ALTER TABLE project_updates ADD COLUMN material_shortage_note TEXT;
ALTER TABLE project_updates ADD COLUMN equipment_issue_note TEXT;
ALTER TABLE project_updates ADD COLUMN progress_claim_kind TEXT NOT NULL DEFAULT 'contractor_reported' CHECK (progress_claim_kind IN ('contractor_reported','supervisor_verified'));

-- 5. Portfolio Showcase Consented Testimonials & Contractor-Reported Totals (No Fake Metrics)
ALTER TABLE tenant_public_profiles ADD COLUMN testimonials_json TEXT NOT NULL DEFAULT '[]';
