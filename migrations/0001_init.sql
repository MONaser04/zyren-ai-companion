-- ŽYREN Companion v1.0 — Initial Serverless SQLite D1 Schema
-- Forward-only sequential migrations via: npx wrangler d1 migrations apply zyren_memory_db --local|--remote
-- Enforces: External-Content FTS5 (porter unicode61 + 3 scoped triggers), Bi-Temporal append-only facts,
-- OWASP ASI06:2026 epistemic classes, JSON1 metadata_json extensibility, and <=256KB packed 1-bit vector shards.

-- 0. Atomic request deduplication for shaky mobile PWA/MCP retries
-- ALWAYS use: INSERT INTO processed_requests (request_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING
CREATE TABLE IF NOT EXISTS processed_requests (
  request_id TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL
);

-- 1. Immutable raw conversation & capture log (NEVER duplicated in FTS5)
CREATE TABLE IF NOT EXISTS episodes (
  id TEXT PRIMARY KEY,                                    -- Lexicographically sortable ULID
  ts TEXT NOT NULL,                                       -- ISO-8601 UTC
  channel TEXT NOT NULL,                                  -- 'pwa' | 'mcp' | 'voice' | 'note'
  space TEXT NOT NULL DEFAULT 'general',                  -- Logical life/project space (auto-routed)
  role TEXT NOT NULL,                                     -- 'user' | 'assistant' | 'note'
  content TEXT NOT NULL,
  privacy_tier TEXT NOT NULL DEFAULT 'assistant_safe',    -- 'assistant_safe' | 'private_no_llm'
  consolidated INTEGER NOT NULL DEFAULT 0,
  metadata_json TEXT CHECK(metadata_json IS NULL OR json_valid(metadata_json)),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_episodes_pending ON episodes(consolidated, ts);

-- 2. Bi-temporal canonical-English atomic facts (core growing brain; minimal secondary indexes for D1 write caps)
CREATE TABLE IF NOT EXISTS facts (
  rowid INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL,                                -- ULID
  idempotency_key TEXT UNIQUE NOT NULL,                   -- sha256(fact_norm + source_episode_id)
  space TEXT NOT NULL DEFAULT 'general',
  fact TEXT NOT NULL,                                     -- Concise canonical English claim
  fact_norm TEXT NOT NULL,                                -- Normalized canonical English text (required by External-Content FTS5)
  keywords_bi TEXT NOT NULL,                              -- Canonical English keywords + optional 2-3 original proper nouns
  epistemic_class TEXT NOT NULL DEFAULT 'direct_user_claim', -- 'direct_user_claim' | 'inferred' | 'hypothetical' | 'external_quote'
  confidence REAL NOT NULL DEFAULT 0.9,
  importance INTEGER NOT NULL DEFAULT 3,                  -- 1..5
  privacy_tier TEXT NOT NULL DEFAULT 'assistant_safe',    -- 'assistant_safe' | 'private_no_llm'
  source_episode_id TEXT,
  evidence_quote TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT,                                          -- NULL = currently valid
  recorded_at TEXT NOT NULL,
  superseded_by TEXT,                                     -- Points to newer fact.id on supersession
  active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,                     -- Optimistic concurrency guard
  schema_version INTEGER NOT NULL DEFAULT 1,
  metadata_json TEXT CHECK(metadata_json IS NULL OR json_valid(metadata_json)),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_facts_active_space ON facts(active, space, updated_at DESC);

-- 3. External-Content FTS5 + 3 Official SQLite Sync Triggers (native English porter stemmer)
-- UPDATE trigger is strictly scoped to UPDATE OF fact_norm, keywords_bi so metadata/active updates incur 0 FTS re-indexing!
CREATE VIRTUAL TABLE IF NOT EXISTS facts_fts USING fts5(
  fact_norm,
  keywords_bi,
  content='facts',
  content_rowid='rowid',
  tokenize='porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS facts_ai AFTER INSERT ON facts BEGIN
  INSERT INTO facts_fts(rowid, fact_norm, keywords_bi)
  VALUES (new.rowid, new.fact_norm, new.keywords_bi);
END;

CREATE TRIGGER IF NOT EXISTS facts_ad AFTER DELETE ON facts BEGIN
  INSERT INTO facts_fts(facts_fts, rowid, fact_norm, keywords_bi)
  VALUES ('delete', old.rowid, old.fact_norm, old.keywords_bi);
END;

CREATE TRIGGER IF NOT EXISTS facts_au AFTER UPDATE OF fact_norm, keywords_bi ON facts BEGIN
  INSERT INTO facts_fts(facts_fts, rowid, fact_norm, keywords_bi)
  VALUES ('delete', old.rowid, old.fact_norm, old.keywords_bi);
  INSERT INTO facts_fts(rowid, fact_norm, keywords_bi)
  VALUES (new.rowid, new.fact_norm, new.keywords_bi);
END;

-- 4. Living Profile Anchor (always injected at turn start, 2-4 KB cap, deterministically regenerated from active facts)
CREATE TABLE IF NOT EXISTS profile (
  key TEXT PRIMARY KEY,                                   -- 'living_profile'
  markdown TEXT NOT NULL,
  source_fact_count INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

-- 5. System watermarks, D1 daily write quota guard, and backup heartbeat
CREATE TABLE IF NOT EXISTS meta_state (
  key TEXT PRIMARY KEY,                                   -- 'last_github_sync_ts' | 'd1_writes_YYYY-MM-DD' | 'last_backup_at'
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 6. Built-In Semantic Index: Packed 1-bit Binary-Quantized vector shards
-- 128 bytes/fact (1024-dim) -> 2,000 facts = 256 KB << 2,000,000-byte D1 row/BLOB ceiling!
CREATE TABLE IF NOT EXISTS vec_shards (
  shard_id INTEGER PRIMARY KEY,
  embed_model TEXT NOT NULL,                              -- '@cf/baai/bge-m3' or 'nvidia/llama-3.2-nemoretriever-300m-embed-v1'
  embed_dim INTEGER NOT NULL DEFAULT 1024,
  fact_ids_json TEXT NOT NULL CHECK(json_valid(fact_ids_json)),
  bq_blob BLOB NOT NULL,
  updated_at TEXT NOT NULL
);

-- 7. Guided Consolidation ("Dreaming") Diff Inbox — human-in-the-loop Approve/Reject for supersessions & contradictions
CREATE TABLE IF NOT EXISTS pending_diffs (
  id TEXT PRIMARY KEY,                                    -- ULID
  kind TEXT NOT NULL,                                     -- 'supersede' | 'merge' | 'flag_contradiction'
  old_fact_id TEXT,
  proposed_fact TEXT NOT NULL,
  proposed_space TEXT NOT NULL DEFAULT 'general',
  proposed_keywords TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',                 -- 'pending' | 'approved' | 'rejected'
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pending_diffs_status ON pending_diffs(status, created_at DESC);
