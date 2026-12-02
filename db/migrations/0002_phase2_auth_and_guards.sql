-- Nirmaan Nexus Migration 0002: WebAuthn Passkey Auth, Recovery, Rate Limits & Atomic D1 Concurrency Guards
-- Adds 7 tables (total schema: 46 tables) + SQLite triggers enforcing atomic D1 batch rollbacks.

PRAGMA foreign_keys = ON;

-- 40. WebAuthn Passkey Credentials
CREATE TABLE webauthn_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key_b64 TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports_json TEXT NOT NULL DEFAULT '[]',
  device_type TEXT NOT NULL CHECK (device_type IN ('singleDevice','multiDevice')),
  backed_up INTEGER NOT NULL DEFAULT 0 CHECK (backed_up IN (0,1)),
  friendly_name TEXT NOT NULL,
  revoked_at TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_webauthn_user ON webauthn_credentials(user_id, revoked_at);

-- 41. Single-Use Expiring WebAuthn Challenges
CREATE TABLE auth_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL UNIQUE,
  ceremony TEXT NOT NULL CHECK (ceremony IN ('registration','authentication','founder_bootstrap','reauth','recovery_enroll')),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  pending_payload_json TEXT,
  expected_rp_id TEXT NOT NULL,
  expected_origin TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_challenges_expiry ON auth_challenges(expires_at, consumed_at);

-- 42. Single-Use High-Entropy Recovery Codes (128-bit CSPRNG, salted SHA-256)
CREATE TABLE recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, code_hash)
);
CREATE INDEX idx_recovery_user ON recovery_codes(user_id, used_at, revoked_at);

-- 43. Server-Side Authentication Rate Limiting
CREATE TABLE auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  blocked_until TEXT
);

-- 44. Singleton Atomic Lock Preventing Repeated Founder Bootstrap
CREATE TABLE platform_bootstrap_lock (
  lock_id INTEGER PRIMARY KEY CHECK (lock_id = 1),
  bootstrapped_user_id TEXT NOT NULL REFERENCES users(id),
  bootstrapped_at TEXT NOT NULL
);

-- 45. Atomic Single-Use Token Consumption Ledger (Aborts D1 batch on replay/expiry/revocation)
CREATE TABLE token_consumptions (
  token_kind TEXT NOT NULL CHECK (token_kind IN ('auth_challenge','invitation','recovery_code')),
  token_id TEXT NOT NULL,
  consumed_by_user_id TEXT,
  consumed_at TEXT NOT NULL,
  PRIMARY KEY (token_kind, token_id)
);

-- 46. Atomic Optimistic Version Lock Ledger (Aborts D1 batch on stale version)
CREATE TABLE entity_version_locks (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('tenant','user','project','quotation','contract','change_request')),
  entity_id TEXT NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 2),
  locked_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id, version_number)
);

-- Guard Triggers: Force SQLite RAISE(ABORT) inside db.batch() if preconditions fail

CREATE TRIGGER trg_consume_challenge_guard
BEFORE INSERT ON token_consumptions
WHEN NEW.token_kind = 'auth_challenge'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM auth_challenges
      WHERE id = NEW.token_id
        AND consumed_at IS NULL
        AND expires_at > NEW.consumed_at
    )
    THEN RAISE(ABORT, 'CHALLENGE_UNAVAILABLE_OR_EXPIRED')
  END;
END;

CREATE TRIGGER trg_consume_invitation_guard
BEFORE INSERT ON token_consumptions
WHEN NEW.token_kind = 'invitation'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM invitations
      WHERE id = NEW.token_id
        AND accepted_at IS NULL
        AND revoked_at IS NULL
        AND expires_at > NEW.consumed_at
    )
    THEN RAISE(ABORT, 'INVITATION_UNAVAILABLE_OR_EXPIRED')
  END;
END;

CREATE TRIGGER trg_consume_recovery_guard
BEFORE INSERT ON token_consumptions
WHEN NEW.token_kind = 'recovery_code'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM recovery_codes
      WHERE id = NEW.token_id
        AND user_id = NEW.consumed_by_user_id
        AND used_at IS NULL
        AND revoked_at IS NULL
    )
    THEN RAISE(ABORT, 'RECOVERY_CODE_UNAVAILABLE')
  END;
END;

CREATE TRIGGER trg_tenant_version_guard
BEFORE INSERT ON entity_version_locks
WHEN NEW.entity_type = 'tenant'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM tenants
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

CREATE TRIGGER trg_user_version_guard
BEFORE INSERT ON entity_version_locks
WHEN NEW.entity_type = 'user'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM users
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

CREATE TRIGGER trg_project_version_guard
BEFORE INSERT ON entity_version_locks
WHEN NEW.entity_type = 'project'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM projects
      WHERE id = NEW.entity_id
        AND version = NEW.version_number - 1
    )
    THEN RAISE(ABORT, 'OPTIMISTIC_VERSION_CONFLICT')
  END;
END;

-- Cross-Tenant Project Membership Guard: User must hold an active tenant_membership in the same tenant
CREATE TRIGGER trg_project_membership_tenant_guard
BEFORE INSERT ON project_memberships
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM tenant_memberships
      WHERE tenant_id = NEW.tenant_id
        AND user_id = NEW.user_id
        AND status = 'active'
    )
    THEN RAISE(ABORT, 'MISSING_ACTIVE_TENANT_MEMBERSHIP')
  END;
END;
