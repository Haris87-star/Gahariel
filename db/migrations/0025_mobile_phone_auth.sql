-- 0025_mobile_phone_auth.sql
-- Enables phone-first password authentication, phone-scoped invitations, and
-- single-use 15-minute WhatsApp password reset links issued by contractors.
-- Safe and idempotent on existing D1 / SQLite schemas (users.email is nullable and
-- users.phone_e164 / invitations.target_phone_e164 already exist from 0001_init.sql).

PRAGMA foreign_keys = ON;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_e164_unique
  ON users(phone_e164)
  WHERE phone_e164 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invitations_target_phone
  ON invitations(tenant_id, target_phone_e164)
  WHERE target_phone_e164 IS NOT NULL;

CREATE TABLE IF NOT EXISTS password_reset_links (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  issued_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pw_reset_links_user
  ON password_reset_links(user_id, consumed_at, expires_at);
