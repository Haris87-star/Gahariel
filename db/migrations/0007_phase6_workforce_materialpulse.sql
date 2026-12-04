-- Nirmaan Nexus Migration 0007: Phase 6 Workforce Scheduling, Leave, Settlements & MaterialPulse
-- Strictly additive & non-destructive migration (63 -> 73 app tables + 3 D1 metadata = 76 SQLite tables).
-- Preserves all Phase 1-5.1 users, passkeys, recovery codes, bootstrap lock, tenants, attendance, wages, and contracts.

PRAGMA foreign_keys = ON;

-- 1. Atomic Stage-Payment Contract Cap Guards (Phase 5 Acceptance Closure)
CREATE TRIGGER trg_invoice_stage_cap_insert
BEFORE INSERT ON invoices
WHEN NEW.status IN ('issued','partially_paid','paid') AND NEW.contract_version_id IS NOT NULL
BEGIN
  SELECT CASE
    WHEN (
      SELECT COALESCE(SUM(total_paise), 0)
      FROM invoices
      WHERE tenant_id = NEW.tenant_id
        AND project_id = NEW.project_id
        AND status IN ('issued','partially_paid','paid')
    ) + NEW.total_paise > (
      SELECT revised_value_paise
      FROM contract_versions
      WHERE id = NEW.contract_version_id
        AND tenant_id = NEW.tenant_id
    )
    THEN RAISE(ABORT, 'STAGE_ALLOCATION_EXCEEDS_CONTRACT')
  END;
END;

CREATE TRIGGER trg_invoice_stage_cap_update
BEFORE UPDATE OF status, total_paise ON invoices
WHEN NEW.status IN ('issued','partially_paid','paid') AND NEW.contract_version_id IS NOT NULL
BEGIN
  SELECT CASE
    WHEN (
      SELECT COALESCE(SUM(total_paise), 0)
      FROM invoices
      WHERE tenant_id = NEW.tenant_id
        AND project_id = NEW.project_id
        AND id <> NEW.id
        AND status IN ('issued','partially_paid','paid')
    ) + NEW.total_paise > (
      SELECT revised_value_paise
      FROM contract_versions
      WHERE id = NEW.contract_version_id
        AND tenant_id = NEW.tenant_id
    )
    THEN RAISE(ABORT, 'STAGE_ALLOCATION_EXCEEDS_CONTRACT')
  END;
END;

-- 2. Extend Canonical Worker Directory & Prevent Duplicate Active Linking in Same Tenant
ALTER TABLE workers ADD COLUMN engagement_type TEXT NOT NULL DEFAULT 'daily_wage' CHECK (engagement_type IN ('daily_wage','measured_piecework','trade_specialist','subcontractor'));
ALTER TABLE workers ADD COLUMN is_head_worker INTEGER NOT NULL DEFAULT 0 CHECK (is_head_worker IN (0,1));
ALTER TABLE workers ADD COLUMN payment_arrangement_note TEXT;
ALTER TABLE workers ADD COLUMN overtime_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (overtime_rate_bps >= 0 AND overtime_rate_bps <= 50000);
ALTER TABLE workers ADD COLUMN night_allowance_paise INTEGER NOT NULL DEFAULT 0 CHECK (night_allowance_paise >= 0);
ALTER TABLE workers ADD COLUMN hourly_rate_paise INTEGER CHECK (hourly_rate_paise IS NULL OR hourly_rate_paise >= 0);
ALTER TABLE workers ADD COLUMN linked_provenance TEXT;
ALTER TABLE workers ADD COLUMN unlinked_at TEXT;

CREATE UNIQUE INDEX idx_workers_unique_linked_user
  ON workers(tenant_id, linked_user_id)
  WHERE linked_user_id IS NOT NULL AND status = 'active';

-- 3. Worker Availability Windows & Exceptional Unavailability (#64)
CREATE TABLE worker_availability (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL,
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  entry_kind TEXT NOT NULL CHECK (entry_kind IN ('weekly_window','date_unavailability')),
  weekday INTEGER CHECK (weekday IS NULL OR (weekday >= 0 AND weekday <= 6)),
  start_time_local TEXT,
  end_time_local TEXT,
  start_at_utc TEXT,
  end_at_utc TEXT,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','unavailable')),
  reason TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_worker_avail_lookup ON worker_availability(tenant_id, worker_id, entry_kind);

-- 4. Planned Shift Assignments (#65) — Separate from Wage Ledgers
CREATE TABLE shift_assignments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  shift_type TEXT NOT NULL CHECK (shift_type IN ('morning','evening','night','overnight')),
  shift_slot TEXT NOT NULL CHECK (shift_slot IN ('morning','evening','night','overnight')),
  scheduled_date TEXT NOT NULL,
  start_at_utc TEXT NOT NULL,
  end_at_utc TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  is_cross_midnight INTEGER NOT NULL DEFAULT 0 CHECK (is_cross_midnight IN (0,1)),
  rest_buffer_minutes INTEGER NOT NULL DEFAULT 0 CHECK (rest_buffer_minutes >= 0),
  travel_buffer_minutes INTEGER NOT NULL DEFAULT 0 CHECK (travel_buffer_minutes >= 0),
  work_description TEXT,
  replaces_assignment_id TEXT,
  transferred_from_project_id TEXT,
  transfer_reason TEXT,
  worker_ack_status TEXT NOT NULL DEFAULT 'not_applicable' CHECK (worker_ack_status IN ('not_applicable','awaiting','acknowledged','declined')),
  worker_ack_at TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','active','completed','cancelled','transferred')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_shift_project_date ON shift_assignments(tenant_id, project_id, scheduled_date, status);
CREATE INDEX idx_shift_worker_utc ON shift_assignments(tenant_id, worker_id, start_at_utc, end_at_utc);
CREATE INDEX idx_shift_linked_utc ON shift_assignments(linked_user_id, start_at_utc, end_at_utc) WHERE linked_user_id IS NOT NULL;

-- 5. Leave Requests (#67) — Defined before conflict trigger references it
CREATE TABLE leave_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  worker_id TEXT NOT NULL,
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  leave_kind TEXT NOT NULL CHECK (leave_kind IN ('full_day','half_day','emergency_absence')),
  pay_mode TEXT NOT NULL DEFAULT 'unpaid' CHECK (pay_mode IN ('unpaid','paid_configured')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  start_at_utc TEXT NOT NULL,
  end_at_utc TEXT NOT NULL,
  reason TEXT,
  submitted_by_mode TEXT NOT NULL CHECK (submitted_by_mode IN ('worker_self','contractor_on_behalf','supervisor_on_behalf')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  wage_ledger_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_leave_worker_status ON leave_requests(tenant_id, worker_id, status, start_date);

-- 6. Atomic Concurrency Conflict Lock Table + Trigger (#66)
CREATE TABLE schedule_conflict_locks (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL,
  linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  assignment_id TEXT NOT NULL,
  start_at_utc TEXT NOT NULL,
  end_at_utc TEXT NOT NULL,
  buffered_start_utc TEXT NOT NULL,
  buffered_end_utc TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (assignment_id),
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES shift_assignments(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_scl_worker ON schedule_conflict_locks(tenant_id, worker_id, start_at_utc, end_at_utc);
CREATE INDEX idx_scl_linked ON schedule_conflict_locks(linked_user_id, start_at_utc, end_at_utc) WHERE linked_user_id IS NOT NULL;

CREATE TRIGGER trg_schedule_conflict_guard
BEFORE INSERT ON schedule_conflict_locks
BEGIN
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM schedule_conflict_locks s
      WHERE (
        (s.tenant_id = NEW.tenant_id AND s.worker_id = NEW.worker_id)
        OR (NEW.linked_user_id IS NOT NULL AND s.linked_user_id = NEW.linked_user_id)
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
        OR (NEW.linked_user_id IS NOT NULL AND lr.linked_user_id = NEW.linked_user_id)
      )
        AND lr.status = 'approved'
        AND NEW.start_at_utc < lr.end_at_utc
        AND lr.start_at_utc < NEW.end_at_utc
    )
    THEN RAISE(ABORT, 'LEAVE_CONFLICT')
  END;
END;

-- 7. Configurable Weekly Rest & Declared Site Holidays (#68)
CREATE TABLE site_holidays (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  holiday_kind TEXT NOT NULL CHECK (holiday_kind IN ('weekly_rest','declared_holiday','site_closure')),
  weekday INTEGER CHECK (weekday IS NULL OR (weekday >= 0 AND weekday <= 6)),
  holiday_date TEXT,
  title TEXT NOT NULL,
  title_kn TEXT,
  is_paid_configured INTEGER NOT NULL DEFAULT 0 CHECK (is_paid_configured IN (0,1)),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_site_holidays_tenant ON site_holidays(tenant_id, project_id, holiday_date);

-- 8. Audited Attendance & Wage Correction Requests (#69)
CREATE TABLE attendance_correction_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  attendance_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  requested_status TEXT NOT NULL CHECK (requested_status IN ('present','half_day','absent')),
  requested_shift_units_milli INTEGER NOT NULL CHECK (requested_shift_units_milli IN (0, 500, 1000, 1500, 2000)),
  reason TEXT NOT NULL,
  requested_by TEXT NOT NULL REFERENCES users(id),
  requested_by_role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  delta_wage_paise INTEGER NOT NULL DEFAULT 0,
  wage_ledger_id TEXT,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  decision_note TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_att_corr_req_status ON attendance_correction_requests(tenant_id, status, created_at);

-- 9. Saturday / Weekly Wage Settlements (#70)
CREATE TABLE weekly_settlements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  worker_id TEXT NOT NULL,
  period_start_date TEXT NOT NULL,
  period_end_date TEXT NOT NULL,
  settlement_date TEXT NOT NULL,
  opening_outstanding_paise INTEGER NOT NULL,
  opening_advance_paise INTEGER NOT NULL,
  period_earned_paise INTEGER NOT NULL,
  period_paid_paise INTEGER NOT NULL,
  closing_outstanding_paise INTEGER NOT NULL,
  closing_advance_paise INTEGER NOT NULL,
  payout_paise INTEGER NOT NULL CHECK (payout_paise >= 0),
  payment_method TEXT CHECK (payment_method IS NULL OR payment_method IN ('cash','upi','bank_transfer','cheque')),
  reference_no TEXT,
  wage_ledger_id TEXT,
  notes TEXT,
  settled_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_weekly_settlement_worker ON weekly_settlements(tenant_id, worker_id, settlement_date);

-- 10. Reconcile attendance_logs for Multi-Shift Support Without Losing Existing Rows
-- Recreate attendance_logs, wage_ledgers, and attendance_corrections together so composite FKs remain valid with PRAGMA foreign_keys = ON.
CREATE TABLE attendance_logs_v6 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  worker_user_id TEXT REFERENCES users(id),
  shift_assignment_id TEXT,
  shift_slot TEXT NOT NULL DEFAULT 'unscheduled' CHECK (shift_slot IN ('morning','evening','night','overnight','unscheduled')),
  work_date TEXT NOT NULL,
  attendance_status TEXT NOT NULL DEFAULT 'present' CHECK (attendance_status IN ('present','half_day','absent')),
  shift_units_milli INTEGER NOT NULL CHECK (shift_units_milli IN (0, 500, 1000, 1500, 2000)),
  daily_rate_snapshot_paise INTEGER NOT NULL CHECK (daily_rate_snapshot_paise >= 0),
  overtime_paise INTEGER NOT NULL DEFAULT 0 CHECK (overtime_paise >= 0),
  night_allowance_paise INTEGER NOT NULL DEFAULT 0 CHECK (night_allowance_paise >= 0),
  wage_accrued_paise INTEGER NOT NULL CHECK (wage_accrued_paise >= 0),
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','voice_confirmed','offline_sync')),
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  UNIQUE (tenant_id, project_id, worker_id, work_date, shift_slot),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE
);

INSERT INTO attendance_logs_v6 (
  id, tenant_id, project_id, worker_id, worker_user_id, shift_assignment_id, shift_slot,
  work_date, attendance_status, shift_units_milli, daily_rate_snapshot_paise,
  overtime_paise, night_allowance_paise, wage_accrued_paise, notes, source, recorded_by, created_at, updated_at
)
SELECT
  id, tenant_id, project_id, worker_id, worker_user_id, NULL, 'unscheduled',
  work_date, attendance_status, shift_units_milli, daily_rate_snapshot_paise,
  0, 0, wage_accrued_paise, notes, source, recorded_by, created_at, updated_at
FROM attendance_logs;

CREATE TABLE wage_ledgers_v6 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT,
  worker_id TEXT NOT NULL,
  worker_user_id TEXT REFERENCES users(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('accrual','payout','advance','adjustment','reversal')),
  amount_paise INTEGER NOT NULL,
  payment_method TEXT CHECK (payment_method IS NULL OR payment_method IN ('cash','upi','bank_transfer','cheque')),
  reference_no TEXT,
  reference_attendance_id TEXT,
  reverses_ledger_id TEXT,
  settlement_id TEXT,
  leave_request_id TEXT,
  entry_date TEXT NOT NULL,
  notes TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES workers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, reference_attendance_id) REFERENCES attendance_logs_v6(tenant_id, id) ON DELETE SET NULL
);

INSERT INTO wage_ledgers_v6 (
  id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
  payment_method, reference_no, reference_attendance_id, reverses_ledger_id,
  settlement_id, leave_request_id, entry_date, notes, recorded_by, created_at
)
SELECT
  id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
  payment_method, reference_no, reference_attendance_id, reverses_ledger_id,
  NULL, NULL, entry_date, notes, recorded_by, created_at
FROM wage_ledgers;

CREATE TABLE attendance_corrections_v6 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  attendance_id TEXT NOT NULL,
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  previous_shift_units_milli INTEGER NOT NULL,
  new_shift_units_milli INTEGER NOT NULL,
  previous_wage_paise INTEGER NOT NULL,
  new_wage_paise INTEGER NOT NULL,
  reason TEXT NOT NULL,
  corrected_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, attendance_id) REFERENCES attendance_logs_v6(tenant_id, id) ON DELETE CASCADE
);

INSERT INTO attendance_corrections_v6 (
  id, tenant_id, attendance_id, previous_status, new_status,
  previous_shift_units_milli, new_shift_units_milli, previous_wage_paise,
  new_wage_paise, reason, corrected_by, created_at
)
SELECT
  id, tenant_id, attendance_id, previous_status, new_status,
  previous_shift_units_milli, new_shift_units_milli, previous_wage_paise,
  new_wage_paise, reason, corrected_by, created_at
FROM attendance_corrections;

DROP TABLE attendance_corrections;
DROP TABLE wage_ledgers;
DROP TABLE attendance_logs;

ALTER TABLE attendance_logs_v6 RENAME TO attendance_logs;
ALTER TABLE wage_ledgers_v6 RENAME TO wage_ledgers;
ALTER TABLE attendance_corrections_v6 RENAME TO attendance_corrections;

CREATE INDEX idx_attendance_project_date ON attendance_logs(tenant_id, project_id, work_date);
CREATE UNIQUE INDEX idx_attendance_unique_shift ON attendance_logs(tenant_id, shift_assignment_id) WHERE shift_assignment_id IS NOT NULL;
CREATE INDEX idx_wage_worker ON wage_ledgers(tenant_id, worker_id, entry_date);
CREATE INDEX idx_wage_project ON wage_ledgers(tenant_id, project_id, entry_date);

-- 11. MaterialPulse Foundations (Extend Existing Materials / POs / Movements + 3 New Tables #71-#73)
ALTER TABLE materials ADD COLUMN category TEXT NOT NULL DEFAULT 'other';
ALTER TABLE materials ADD COLUMN low_stock_threshold_milli INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_threshold_milli >= 0);
ALTER TABLE materials ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived'));
ALTER TABLE materials ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE purchase_orders ADD COLUMN supplier_name TEXT;
ALTER TABLE purchase_orders ADD COLUMN supplier_phone TEXT;
ALTER TABLE purchase_orders ADD COLUMN expected_delivery_date TEXT;
ALTER TABLE purchase_orders ADD COLUMN terms_text TEXT;
ALTER TABLE purchase_orders ADD COLUMN material_request_id TEXT;
ALTER TABLE purchase_orders ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE purchase_orders ADD COLUMN updated_by TEXT;

ALTER TABLE purchase_order_items ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE material_movements ADD COLUMN reference_transfer_id TEXT;
ALTER TABLE material_movements ADD COLUMN reference_request_id TEXT;
ALTER TABLE material_movements ADD COLUMN reference_recovery_id TEXT;
ALTER TABLE material_movements ADD COLUMN notes TEXT;
ALTER TABLE material_movements ADD COLUMN reverses_movement_id TEXT;

CREATE TRIGGER trg_materials_no_negative_stock
BEFORE UPDATE OF current_stock_milli ON materials
WHEN NEW.current_stock_milli < 0
BEGIN
  SELECT RAISE(ABORT, 'NEGATIVE_MATERIAL_STOCK');
END;

-- Material Requests (#71)
CREATE TABLE material_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  material_id TEXT,
  material_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  requested_qty_milli INTEGER NOT NULL CHECK (requested_qty_milli > 0),
  required_by_date TEXT,
  task_id TEXT,
  urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('normal','urgent')),
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft','submitted','approved','rejected','fulfilled','cancelled')),
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  rejection_reason TEXT,
  requested_by TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, material_id) REFERENCES materials(tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX idx_mat_req_project ON material_requests(tenant_id, project_id, status);

-- Partial Deliveries & Receipt Verification (#72)
CREATE TABLE material_deliveries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  purchase_order_id TEXT NOT NULL,
  supplier_challan_ref TEXT,
  supplier_invoice_ref TEXT,
  delivery_date TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('supplier_reported','verified','rejected')),
  accepted_total_paise INTEGER NOT NULL DEFAULT 0 CHECK (accepted_total_paise >= 0),
  items_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  reported_by TEXT NOT NULL REFERENCES users(id),
  verified_by TEXT REFERENCES users(id),
  verified_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, purchase_order_id) REFERENCES purchase_orders(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_mat_deliv_po ON material_deliveries(tenant_id, purchase_order_id, verification_status);

-- Inter-Site Material Transfers (#73)
CREATE TABLE material_transfers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  from_project_id TEXT NOT NULL,
  to_project_id TEXT NOT NULL,
  from_material_id TEXT NOT NULL,
  to_material_id TEXT NOT NULL,
  material_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paise >= 0),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('in_transit','received','cancelled')),
  out_movement_id TEXT,
  in_movement_id TEXT,
  notes TEXT,
  initiated_by TEXT NOT NULL REFERENCES users(id),
  received_by TEXT REFERENCES users(id),
  received_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (from_project_id <> to_project_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, from_project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, to_project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, from_material_id) REFERENCES materials(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, to_material_id) REFERENCES materials(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_mat_transfer_tenant ON material_transfers(tenant_id, from_project_id, to_project_id);
