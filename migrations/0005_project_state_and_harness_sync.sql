-- ŽYREN AI Companion v1.2 — Forward-Only Migration 0005:
-- 1. Bi-Temporal State Slots (`state_key`) for non-bloating Project State succession
--    (e.g. `project_state:zyren-ai-tutor` automatically supersedes previous active state while keeping 100% history!)
-- 2. Universal Harness Checkpoint ledger (idempotency & cooldown across Antigravity, OpenCode, Claude Code, future IDEs)

ALTER TABLE facts ADD COLUMN state_key TEXT;
CREATE INDEX IF NOT EXISTS idx_facts_state_key ON facts(state_key, active, archived);

CREATE TABLE IF NOT EXISTS harness_checkpoints (
  session_key TEXT PRIMARY KEY,
  harness TEXT NOT NULL,
  workspace TEXT NOT NULL,
  last_checkpoint_at TEXT NOT NULL,
  last_turn_count INTEGER NOT NULL DEFAULT 0,
  last_digest_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_harness_cp_workspace ON harness_checkpoints(workspace, updated_at DESC);
