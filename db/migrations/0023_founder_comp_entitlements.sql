-- Migration 0023: Founder Complimentary Entitlements & Email/Password Trial Backfill
-- 1) Adds complimentary partner columns on subscription_entitlements.
-- 2) Backfills active 30-day card-free trial rows for existing active contractor tenants
--    created via Email + Password that lack entitlement or trial history records.

ALTER TABLE subscription_entitlements ADD COLUMN comp_tier TEXT;
ALTER TABLE subscription_entitlements ADD COLUMN comp_reason TEXT;
ALTER TABLE subscription_entitlements ADD COLUMN comp_granted_by TEXT;
ALTER TABLE subscription_entitlements ADD COLUMN comp_granted_at TEXT;

INSERT OR IGNORE INTO subscription_entitlements (
  id,
  tenant_id,
  plan_code,
  plan_version,
  entitlement_state,
  is_lifetime_complimentary,
  active_project_limit,
  trial_started_at,
  trial_ends_at,
  billing_channel,
  grant_reason,
  policy_effective_at,
  version,
  created_at,
  updated_at
)
SELECT
  'ent_pw_' || t.id,
  t.id,
  'individual_contractor',
  1,
  'trial',
  0,
  5,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+30 days'),
  'none',
  'Automatic 30-day trial backfill for email/password contractor registration',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM tenants t
WHERE t.status = 'active'
  AND t.owner_user_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM user_passwords up WHERE up.user_id = t.owner_user_id
  )
  AND NOT EXISTS (
    SELECT 1 FROM subscription_entitlements se WHERE se.tenant_id = t.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM subscription_trial_history sth WHERE sth.tenant_id = t.id
  );

INSERT OR IGNORE INTO subscription_trial_history (
  tenant_id,
  started_at,
  ends_at,
  activated_by_user_id,
  created_at
)
SELECT
  t.id,
  se.trial_started_at,
  se.trial_ends_at,
  t.owner_user_id,
  se.created_at
FROM tenants t
JOIN subscription_entitlements se ON se.tenant_id = t.id
WHERE se.id = 'ent_pw_' || t.id
  AND t.owner_user_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM subscription_trial_history sth WHERE sth.tenant_id = t.id
  );
