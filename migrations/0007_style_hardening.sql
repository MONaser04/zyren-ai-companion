-- ŽYREN AI Companion v1.4 — Forward-Only Migration 0007:
-- Forensic Hardening for Adaptive Personal Style Profile:
-- 1. Composite index on `episodes` so daily style sync & bootstrap never full-table scan
-- 2. `draft_profile_id` on `style_exemplars` so unapproved draft exemplars stay isolated (`archived=1`) until approved

CREATE INDEX IF NOT EXISTS idx_episodes_style
  ON episodes(role, archived, privacy_tier, channel, ts);

ALTER TABLE style_exemplars ADD COLUMN draft_profile_id TEXT;

CREATE INDEX IF NOT EXISTS idx_style_exemplars_draft
  ON style_exemplars(draft_profile_id);
