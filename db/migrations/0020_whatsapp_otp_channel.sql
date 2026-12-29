-- 0020_whatsapp_otp_channel.sql
-- Backward-compatible expand-and-contract migration adding single-channel WhatsApp OTP support
-- alongside existing Email and Mobile SMS OTP channels. Zero existing rows are dropped or altered.

PRAGMA foreign_keys = OFF;

-- 1. Extend sessions.auth_method CHECK constraint to include 'otp_whatsapp'
CREATE TABLE sessions_p20_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_secret_hash TEXT NOT NULL,
  active_tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  auth_method TEXT NOT NULL CHECK (
    auth_method IN (
      'passkey',
      'recovery_code',
      'bootstrap',
      'invite_enroll',
      'otp_sms',
      'otp_whatsapp',
      'otp_email'
    )
  ),
  device_label TEXT,
  recent_auth_at TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO sessions_p20_new (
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
ALTER TABLE sessions_p20_new RENAME TO sessions;
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);

-- 2. Extend user_contacts.verification_provenance to include 'otp_whatsapp'
CREATE TABLE user_contacts_p20_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_type TEXT NOT NULL CHECK (contact_type IN ('email', 'phone')),
  contact_value TEXT NOT NULL,
  verified_at TEXT,
  verification_provenance TEXT CHECK (
    verification_provenance IN (
      'webauthn_registration',
      'otp_email',
      'otp_sms',
      'otp_whatsapp',
      'founder_bootstrap',
      'invitation'
    )
  ),
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO user_contacts_p20_new (
  id, user_id, contact_type, contact_value, verified_at,
  verification_provenance, revoked_at, created_at, updated_at
)
SELECT
  id, user_id, contact_type, contact_value, verified_at,
  verification_provenance, revoked_at, created_at, updated_at
FROM user_contacts;

DROP TABLE user_contacts;
ALTER TABLE user_contacts_p20_new RENAME TO user_contacts;
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_contacts_active_unique
  ON user_contacts(contact_type, contact_value)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_user_contacts_user_id ON user_contacts(user_id);

-- 3. Extend otp_challenges.channel to include 'whatsapp'
CREATE TABLE otp_challenges_p20_new (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp')),
  destination TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (
    purpose IN (
      'register_phone',
      'register_email',
      'login_phone',
      'login_email',
      'link_contact',
      'recovery'
    )
  ),
  code_hmac_sha256 TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  resend_available_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO otp_challenges_p20_new (
  id, user_id, channel, destination, purpose, code_hmac_sha256,
  attempt_count, max_attempts, resend_available_at, expires_at,
  consumed_at, created_at
)
SELECT
  id, user_id, channel, destination, purpose, code_hmac_sha256,
  attempt_count, max_attempts, resend_available_at, expires_at,
  consumed_at, created_at
FROM otp_challenges;

DROP TABLE otp_challenges;
ALTER TABLE otp_challenges_p20_new RENAME TO otp_challenges;
CREATE INDEX IF NOT EXISTS idx_otp_challenges_dest ON otp_challenges(channel, destination, purpose);

PRAGMA foreign_keys = ON;
