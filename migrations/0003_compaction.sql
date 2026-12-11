-- Migration 0003: Conversation Auto-Compaction & Rolling Summary
-- Preserves full raw episodes in D1 for UI history while injecting compact rolling summary for long threads.

ALTER TABLE conversations ADD COLUMN summary_md TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN compacted_up_to_ts TEXT;
ALTER TABLE conversations ADD COLUMN compacted_count INTEGER NOT NULL DEFAULT 0;
