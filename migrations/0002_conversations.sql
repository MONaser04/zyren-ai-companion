-- ŽYREN Companion v1.0 — Forward-Only Migration 0002: Persistent Multi-Conversation History
-- Adds first-class conversations so past chats persist, can be reopened, renamed, or deleted.

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  space TEXT NOT NULL DEFAULT 'general',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversations_updated ON conversations(updated_at DESC);

ALTER TABLE episodes ADD COLUMN conversation_id TEXT;
CREATE INDEX IF NOT EXISTS idx_episodes_conv ON episodes(conversation_id, ts ASC);
