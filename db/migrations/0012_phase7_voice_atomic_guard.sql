-- Phase 7 Final Voice Execution Safety Patch: Database-Atomic Draft Version & State Lock
ALTER TABLE voice_draft_execution_locks ADD COLUMN expected_version INTEGER NOT NULL DEFAULT 1;

CREATE TRIGGER IF NOT EXISTS trg_voice_lock_check_version
BEFORE INSERT ON voice_draft_execution_locks
WHEN NOT EXISTS (
  SELECT 1 FROM voice_drafts
  WHERE id = NEW.draft_id
    AND status = 'pending_confirmation'
    AND version = NEW.expected_version
)
BEGIN
  SELECT RAISE(ABORT, 'VOICE_DRAFT_STATE_CONFLICT');
END;
