-- 0021_email_password_auth.sql
-- Backward-compatible local migration adding Email + Password credentials
-- and extending sessions.auth_method with 'password'.
-- DO NOT apply to production D1 without separate explicit founder approval.

PRAGMA foreign_keys = OFF;

-- 1. Separate credential table so existing users rows are never altered destructively
CREATE TABLE IF NOT EXISTS user_passwords (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  algorithm TEXT NOT NULL DEFAULT 'pbkdf2_sha256',
  iterations INTEGER NOT NULL DEFAULT 100000,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 2. Expand-and-contract sessions table to include 'password' auth_method
CREATE TABLE sessions_p21_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_secret_hash TEXT NOT NULL,
  active_tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  auth_method TEXT NOT NULL CHECK (
    auth_method IN (
      'passkey',
      'password',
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

INSERT INTO sessions_p21_new (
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
ALTER TABLE sessions_p21_new RENAME TO sessions;
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);

PRAGMA foreign_keys = ON;
