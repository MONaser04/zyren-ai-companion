-- ŽYREN AI Companion v1.1 — Forward-Only Migration 0004:
-- 1. Pinned Top Rules (Always-In-Context Core Memory Tier; separate from transient instructions)
-- 2. Reversible Archive & Provenance Audit Trail (archived_by: 'user' | 'ai' | 'mcp', archive_reason)
-- 3. SQLite Engine-Level Zero-Delete Protection (BEFORE DELETE RAISE(ABORT) on facts, episodes, conversations)

-- Top Rules & Archive metadata on facts (0 FTS5 re-index writes because facts_au only fires on fact_norm/keywords_bi!)
ALTER TABLE facts ADD COLUMN is_top INTEGER NOT NULL DEFAULT 0;
ALTER TABLE facts ADD COLUMN pinned_at TEXT;
ALTER TABLE facts ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE facts ADD COLUMN archived_at TEXT;
ALTER TABLE facts ADD COLUMN archived_by TEXT;
ALTER TABLE facts ADD COLUMN archive_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_facts_top ON facts(is_top, active, archived, pinned_at DESC);
CREATE INDEX IF NOT EXISTS idx_facts_archived ON facts(archived, archived_at DESC);

-- Reversible Archive metadata on conversations & episodes (Zero-Delete even for chat threads & edit/retry!)
ALTER TABLE conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE conversations ADD COLUMN archived_at TEXT;
CREATE INDEX IF NOT EXISTS idx_conversations_archived ON conversations(archived, updated_at DESC);

ALTER TABLE episodes ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE episodes ADD COLUMN archived_at TEXT;

-- SQLite Engine-Level Zero-Delete Sovereignty Guard (OWASP ASI06:2026 Anti-Amnesia Defense)
-- Physically prevents ANY code path, bug, or AI action from permanently deleting memories or chat history.
CREATE TRIGGER IF NOT EXISTS facts_forbid_delete
BEFORE DELETE ON facts
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Permanent deletion of memories is forbidden. Archive instead.');
END;

CREATE TRIGGER IF NOT EXISTS episodes_forbid_delete
BEFORE DELETE ON episodes
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Permanent deletion of episodes is forbidden. Archive instead.');
END;

CREATE TRIGGER IF NOT EXISTS conversations_forbid_delete
BEFORE DELETE ON conversations
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Permanent deletion of conversations is forbidden. Archive instead.');
END;
