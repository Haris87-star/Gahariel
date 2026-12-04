-- Phase 8 Targeted Safety & Concurrency Closure

-- 1. Atomic Task Version Locks (prevents concurrent task completion vs failed inspection / cancellation races)
CREATE TABLE IF NOT EXISTS task_version_locks (
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_version INTEGER NOT NULL,
  locked_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, task_id, task_version)
);

-- 2. Atomic Building Passport Handover Version Locks
CREATE TABLE IF NOT EXISTS passport_version_locks (
  tenant_id TEXT NOT NULL,
  passport_id TEXT NOT NULL,
  passport_version INTEGER NOT NULL,
  locked_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, passport_id, passport_version)
);
