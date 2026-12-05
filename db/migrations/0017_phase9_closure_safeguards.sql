-- Phase 9 Final Closure, Data Freedom & Commercial Integrity Patch
-- Additive migration 0017: preserves all 0001-0016 tables and staging data.

-- 1. Persist recipient provenance on BuildingLife Passport handover
ALTER TABLE building_passports ADD COLUMN transferred_to_user_id TEXT REFERENCES users(id);

-- 2. Persist required inspection categories on work_tasks for DB-backed readiness checks
ALTER TABLE work_tasks ADD COLUMN required_inspection_types_json TEXT NOT NULL DEFAULT '[]';

-- 3. Persist document origin on supplier_purchases
ALTER TABLE supplier_purchases ADD COLUMN document_origin TEXT NOT NULL DEFAULT 'gahariel_generated_purchase_summary';
