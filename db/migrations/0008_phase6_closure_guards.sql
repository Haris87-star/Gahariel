-- Nirmaan Nexus Migration 0008: Phase 6 Final Acceptance Closure Guards
-- Additive atomic D1 triggers and concurrency lock tables for:
-- 1) PO receipt over-delivery & double-verification prevention
-- 2) Weekly settlement worker-level concurrency guard
-- 3) Canonical worker schedule conflict prevention on UPDATE (account linking / shift transfers)

ALTER TABLE workers ADD COLUMN settlement_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE material_deliveries ADD COLUMN verified_delivery_id TEXT;

-- #74 Worker Weekly Settlement Concurrency Lock Table
CREATE TABLE worker_settlement_version_locks (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL,
  settlement_version INTEGER NOT NULL CHECK (settlement_version >= 2),
  settlement_id TEXT NOT NULL,
  locked_at TEXT NOT NULL,
  PRIMARY KEY (worker_id, settlement_version),
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);

-- Atomic Trigger 1: Prevent PO item delivered_qty_milli from ever exceeding ordered_qty_milli
CREATE TRIGGER trg_po_item_no_over_deliver
BEFORE UPDATE OF delivered_qty_milli ON purchase_order_items
WHEN NEW.delivered_qty_milli > NEW.ordered_qty_milli OR NEW.delivered_qty_milli < 0
BEGIN
  SELECT CASE
    WHEN 1 = 1 THEN RAISE(ABORT, 'PO_OVER_DELIVERY')
  END;
END;

-- Atomic Trigger 2: Prevent a supplier-reported delivery from being verified more than once
CREATE TRIGGER trg_po_delivery_no_double_verify
BEFORE UPDATE OF verified_delivery_id ON material_deliveries
WHEN OLD.verified_delivery_id IS NOT NULL AND NEW.verified_delivery_id IS NOT NULL
BEGIN
  SELECT CASE
    WHEN 1 = 1 THEN RAISE(ABORT, 'DELIVERY_ALREADY_VERIFIED')
  END;
END;

-- Atomic Trigger 3: Enforce cross-business schedule & leave conflict guards on UPDATE (e.g. account linking or transfer)
CREATE TRIGGER trg_schedule_conflict_guard_update
BEFORE UPDATE OF linked_user_id, start_at_utc, end_at_utc, buffered_start_utc, buffered_end_utc ON schedule_conflict_locks
WHEN NEW.linked_user_id IS NOT NULL
BEGIN
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM schedule_conflict_locks s
      WHERE (
        (s.tenant_id = NEW.tenant_id AND s.worker_id = NEW.worker_id)
        OR (s.linked_user_id = NEW.linked_user_id)
      )
        AND s.assignment_id <> NEW.assignment_id
        AND NEW.buffered_start_utc < s.buffered_end_utc
        AND s.buffered_start_utc < NEW.buffered_end_utc
    )
    THEN RAISE(ABORT, 'SCHEDULE_CONFLICT')
    WHEN EXISTS (
      SELECT 1 FROM leave_requests lr
      WHERE (
        (lr.tenant_id = NEW.tenant_id AND lr.worker_id = NEW.worker_id)
        OR (lr.linked_user_id = NEW.linked_user_id)
      )
        AND lr.status = 'approved'
        AND NEW.start_at_utc < lr.end_at_utc
        AND lr.start_at_utc < NEW.end_at_utc
    )
    THEN RAISE(ABORT, 'LEAVE_CONFLICT')
  END;
END;
