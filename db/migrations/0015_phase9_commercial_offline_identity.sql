-- Migration 0015: Phase 9 Commercial Policy Engine, Offline Sync Telemetry,
-- Canonical Identity / Disabled OTP, Privacy Consents, Impact Analytics & Security Monitoring
-- Strictly additive & rollback-compatible; preserves all Phase 0-8 data.

-- 1. Versioned Commercial Plans & Server-Authoritative Entitlements (BR-21..24, AC-ENT-01..07)
CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  plan_code TEXT NOT NULL CHECK (
    plan_code IN (
      'individual_contractor',
      'professional_contractor',
      'multi_site_company',
      'custom_solutions',
      'complimentary_premium'
    )
  ),
  plan_version INTEGER NOT NULL,
  display_name_en TEXT NOT NULL,
  display_name_kn TEXT NOT NULL,
  monthly_price_paise INTEGER NOT NULL CHECK (monthly_price_paise >= 0),
  active_project_limit INTEGER,
  policy_effective_from TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (plan_code, plan_version)
);

INSERT OR IGNORE INTO subscription_plans (
  id, plan_code, plan_version, display_name_en, display_name_kn,
  monthly_price_paise, active_project_limit, policy_effective_from, is_active, created_at
) VALUES
  ('plan_ind_v1', 'individual_contractor', 1, 'Individual Contractor', 'ವೈಯಕ್ತಿಕ ಗುತ್ತಿಗೆದಾರ', 49900, 5, '2026-12-01T00:00:00.000Z', 1, '2026-12-05T00:00:00.000Z'),
  ('plan_pro_v1', 'professional_contractor', 1, 'Professional Contractor', 'ವೃತ್ತಿಪರ ಗುತ್ತಿಗೆದಾರ', 99900, 20, '2026-12-01T00:00:00.000Z', 1, '2026-12-05T00:00:00.000Z'),
  ('plan_multi_v1', 'multi_site_company', 1, 'Multi-Site Company', 'ಬಹು-ಸೈಟ್ ಕಂಪನಿ', 249900, 100, '2026-12-01T00:00:00.000Z', 1, '2026-12-05T00:00:00.000Z'),
  ('plan_custom_v1', 'custom_solutions', 1, 'Custom Solutions', 'ಕಸ್ಟಮ್ ಪರಿಹಾರಗಳು', 999900, NULL, '2026-12-01T00:00:00.000Z', 1, '2026-12-05T00:00:00.000Z'),
  ('plan_comp_v1', 'complimentary_premium', 1, 'Complimentary Premium', 'ಉಚಿತ ಪ್ರೀಮಿಯಂ', 0, NULL, '2026-12-01T00:00:00.000Z', 1, '2026-12-05T00:00:00.000Z');

CREATE TABLE IF NOT EXISTS subscription_entitlements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL CHECK (
    plan_code IN (
      'individual_contractor',
      'professional_contractor',
      'multi_site_company',
      'custom_solutions',
      'complimentary_premium'
    )
  ),
  plan_version INTEGER NOT NULL DEFAULT 1,
  entitlement_state TEXT NOT NULL CHECK (
    entitlement_state IN (
      'unentitled',
      'trial',
      'paid',
      'complimentary',
      'grace',
      'expired_readonly',
      'suspended'
    )
  ),
  is_lifetime_complimentary INTEGER NOT NULL DEFAULT 0 CHECK (is_lifetime_complimentary IN (0, 1)),
  active_project_limit INTEGER,
  trial_started_at TEXT,
  trial_ends_at TEXT,
  current_period_start TEXT,
  current_period_end TEXT,
  grace_ends_at TEXT,
  autopay_enabled INTEGER NOT NULL DEFAULT 0 CHECK (autopay_enabled IN (0, 1)),
  autopay_cancelled_at TEXT,
  billing_channel TEXT NOT NULL DEFAULT 'none' CHECK (
    billing_channel IN ('none', 'web_razorpay', 'google_play', 'manual_invoice', 'closed_pilot')
  ),
  provider_subscription_id TEXT,
  granted_by_user_id TEXT REFERENCES users(id),
  grant_reason TEXT,
  policy_effective_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_entitlement_version_locks (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  locked_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, version_number)
);

CREATE TABLE IF NOT EXISTS subscription_trial_history (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  activated_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_entitlement_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  provider_code TEXT NOT NULL DEFAULT 'internal',
  provider_event_id TEXT,
  amount_paise INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  period_start TEXT,
  period_end TEXT,
  actor_user_id TEXT REFERENCES users(id),
  reason TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  UNIQUE (provider_code, provider_event_id)
);

CREATE TRIGGER IF NOT EXISTS trg_sub_ent_events_no_update
BEFORE UPDATE ON subscription_entitlement_events
BEGIN
  SELECT RAISE(ABORT, 'subscription_entitlement_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_sub_ent_events_no_delete
BEFORE DELETE ON subscription_entitlement_events
BEGIN
  SELECT RAISE(ABORT, 'subscription_entitlement_events is append-only');
END;

-- Backfill documented temporary closed-pilot entitlements for pre-existing tenants at migration time
INSERT OR IGNORE INTO subscription_entitlements (
  id, tenant_id, plan_code, plan_version, entitlement_state,
  is_lifetime_complimentary, active_project_limit,
  current_period_start, current_period_end,
  billing_channel, grant_reason, policy_effective_at,
  version, created_at, updated_at
)
SELECT
  'ent_pilot_' || id,
  id,
  'professional_contractor',
  1,
  CASE WHEN status = 'suspended' THEN 'suspended' ELSE 'complimentary' END,
  0,
  20,
  created_at,
  '2027-03-31T23:59:59.000Z',
  'closed_pilot',
  'Documented Phase 9 closed-pilot temporary entitlement preserving existing staging access',
  '2026-12-05T00:00:00.000Z',
  1,
  created_at,
  updated_at
FROM tenants;

-- 2. Expand-and-Contract sessions table to support optional disabled OTP auth_method values (AC-OTP-05)
CREATE TABLE sessions_p9_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_secret_hash TEXT NOT NULL,
  active_tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  auth_method TEXT NOT NULL CHECK (
    auth_method IN ('passkey', 'recovery_code', 'bootstrap', 'invite_enroll', 'otp_sms', 'otp_email')
  ),
  device_label TEXT,
  recent_auth_at TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO sessions_p9_new (
  id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
  auth_method, device_label, recent_auth_at, idle_expires_at,
  expires_at, revoked_at, created_at
)
SELECT
  id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
  auth_method, device_label, recent_auth_at, idle_expires_at,
  expires_at, revoked_at, created_at
FROM sessions;

DROP TABLE sessions;
ALTER TABLE sessions_p9_new RENAME TO sessions;
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);

-- 3. Canonical Verified Contacts & Disabled OTP Foundations (AC-OTP-01..06)
CREATE TABLE IF NOT EXISTS user_contacts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_type TEXT NOT NULL CHECK (contact_type IN ('email', 'phone')),
  contact_value TEXT NOT NULL,
  verified_at TEXT,
  verification_provenance TEXT CHECK (
    verification_provenance IN ('webauthn_registration', 'otp_email', 'otp_sms', 'founder_bootstrap', 'invitation')
  ),
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_contacts_active_unique
  ON user_contacts(contact_type, contact_value)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_user_contacts_user_id ON user_contacts(user_id);

CREATE TABLE IF NOT EXISTS otp_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  destination TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (
    purpose IN ('register_phone', 'register_email', 'login_phone', 'login_email', 'link_contact', 'recovery')
  ),
  code_hmac_sha256 TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  resend_available_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_dest ON otp_challenges(channel, destination, purpose);

CREATE TABLE IF NOT EXISTS otp_consumptions (
  challenge_id TEXT PRIMARY KEY REFERENCES otp_challenges(id) ON DELETE CASCADE,
  consumed_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_otp_no_reconsume
BEFORE UPDATE ON otp_consumptions
BEGIN
  SELECT RAISE(ABORT, 'OTP challenge already consumed');
END;

-- 4. Privacy Policies, Versioned Consent, Data Export & Account Deletion (AC-LEG-01..03)
CREATE TABLE IF NOT EXISTS policy_documents (
  id TEXT PRIMARY KEY,
  policy_key TEXT NOT NULL,
  locale TEXT NOT NULL CHECK (locale IN ('en', 'kn')),
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  effective_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (policy_key, locale, version)
);

CREATE TABLE IF NOT EXISTS policy_acceptances (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE,
  policy_key TEXT NOT NULL,
  locale TEXT NOT NULL CHECK (locale IN ('en', 'kn')),
  policy_version TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  withdrawn_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_policy_acceptances_user ON policy_acceptances(user_id, policy_key);

CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'worker', 'customer', 'contractor')),
  subject_id TEXT NOT NULL,
  consent_scope TEXT NOT NULL CHECK (
    consent_scope IN ('voice_mic', 'worker_photo', 'customer_property_media', 'marketing_case_study', 'analytics_optional')
  ),
  purpose TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'internal',
  locale TEXT NOT NULL CHECK (locale IN ('en', 'kn')),
  policy_version TEXT NOT NULL,
  policy_digest TEXT NOT NULL,
  authorized_actor_id TEXT NOT NULL REFERENCES users(id),
  granted_at TEXT NOT NULL,
  retention_until TEXT,
  withdrawn_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_consent_records_tenant ON consent_records(tenant_id, consent_scope);

CREATE TABLE IF NOT EXISTS data_export_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'tenant', 'project', 'worker')),
  status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
  record_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account_deletion_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  request_kind TEXT NOT NULL CHECK (request_kind IN ('account_deletion', 'tenant_closure')),
  status TEXT NOT NULL CHECK (status IN ('pending_grace', 'cancelled', 'completed')),
  grace_ends_at TEXT NOT NULL,
  retention_summary_json TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  cancelled_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_account_deletion_user ON account_deletion_requests(user_id, status);

-- 5. Founder Impact Analytics, Security Monitoring, Announcements, Feedback & Sync Telemetry
CREATE TABLE IF NOT EXISTS founder_impact_case_studies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title_en TEXT NOT NULL,
  title_kn TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  summary_kn TEXT NOT NULL,
  purpose TEXT NOT NULL,
  audience TEXT NOT NULL,
  consent_record_id TEXT NOT NULL REFERENCES consent_records(id),
  retention_until TEXT NOT NULL,
  withdrawn_at TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warn', 'critical')),
  tenant_id TEXT,
  actor_user_id TEXT,
  route TEXT NOT NULL,
  ip_hash TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_security_events_created ON security_events(created_at DESC);

CREATE TABLE IF NOT EXISTS platform_announcements (
  id TEXT PRIMARY KEY,
  title_en TEXT NOT NULL,
  title_kn TEXT NOT NULL,
  body_en TEXT NOT NULL,
  body_kn TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'maintenance', 'security')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS tenant_feedback_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('bug', 'voice', 'offline', 'usability', 'feature')),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offline_sync_batches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_size INTEGER NOT NULL,
  succeeded_count INTEGER NOT NULL,
  conflict_count INTEGER NOT NULL,
  failed_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
