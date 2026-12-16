-- ŽYREN AI Companion v1.3 — Forward-Only Migration 0006:
-- Adaptive Personal Style Profile (Zero-Delete, Language-Partitioned ar_en/en, Bounded IDE Intake)
-- 1. `style_profiles`: Append-only versioned style blueprints + user-locked manual overrides
-- 2. `style_exemplars`: Voice-cleaned authentic user exemplars + contrastive pairs + `ide_safe` scope
-- 3. `style_intake`: Bounded, SHA-256 deduplicated human-only IDE speech staging buffer (never pollutes `episodes`)
-- 4. SQLite Engine-Level Zero-Delete triggers on all 3 tables (Archive-Only Sovereignty Policy)

CREATE TABLE IF NOT EXISTS style_profiles (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('draft', 'active', 'superseded', 'rejected', 'archived')),
  blueprint_json TEXT NOT NULL CHECK(json_valid(blueprint_json)),
  manual_overrides_md TEXT NOT NULL DEFAULT '',
  base_prompt TEXT NOT NULL DEFAULT '',
  source_sample_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'auto_sync' CHECK(created_by IN ('auto_sync', 'bootstrap', 'user_edit', 'rollback', 'import')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
  archived_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_style_profiles_status
  ON style_profiles(status, version DESC);
CREATE INDEX IF NOT EXISTS idx_style_profiles_updated
  ON style_profiles(updated_at DESC);

CREATE TABLE IF NOT EXISTS style_exemplars (
  id TEXT PRIMARY KEY,
  origin_hash TEXT NOT NULL UNIQUE,
  lang TEXT NOT NULL CHECK(lang IN ('ar_en', 'en', 'other')),
  source_channel TEXT NOT NULL CHECK(source_channel IN ('pwa', 'voice', 'ide', 'manual_seed')),
  cleaned_text TEXT NOT NULL,
  generic_ai_contrast TEXT NOT NULL DEFAULT '',
  ide_safe INTEGER NOT NULL DEFAULT 0 CHECK(ide_safe IN (0, 1)),
  locked_by_user INTEGER NOT NULL DEFAULT 0 CHECK(locked_by_user IN (0, 1)),
  score REAL NOT NULL DEFAULT 0.8,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_style_exemplars_active
  ON style_exemplars(archived, lang, ide_safe, locked_by_user DESC, score DESC);
CREATE INDEX IF NOT EXISTS idx_style_exemplars_updated
  ON style_exemplars(updated_at DESC);

CREATE TABLE IF NOT EXISTS style_intake (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL UNIQUE,
  harness TEXT NOT NULL,
  workspace TEXT NOT NULL,
  lang TEXT NOT NULL CHECK(lang IN ('ar_en', 'en', 'other')),
  text TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0, 1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_style_intake_pending
  ON style_intake(consumed, archived, created_at ASC);

-- SQLite Engine-Level Zero-Delete Sovereignty Guards
CREATE TRIGGER IF NOT EXISTS style_profiles_forbid_delete
BEFORE DELETE ON style_profiles
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Permanent deletion of style_profiles is forbidden. Archive or supersede instead.');
END;

CREATE TRIGGER IF NOT EXISTS style_exemplars_forbid_delete
BEFORE DELETE ON style_exemplars
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Permanent deletion of style_exemplars is forbidden. Archive instead.');
END;

CREATE TRIGGER IF NOT EXISTS style_intake_forbid_delete
BEFORE DELETE ON style_intake
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Permanent deletion of style_intake is forbidden. Mark consumed/archived instead.');
END;
