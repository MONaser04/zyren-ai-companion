#!/usr/bin/env python3
"""
ŽYREN AI Companion v1.0 — 20-Year Sovereignty Rebuild Script (`tools/rebuild_from_git.py`)

Replays every immutable plaintext delta file (`deltas/**/*.jsonl`) + `PROFILE_ANCHOR.md`
from your Private GitHub / Local Laptop Vault into a brand-new, identical SQLite + FTS5
database (`porter unicode61` + 3 sync triggers) in seconds — zero vendor lock-in!

Usage:
  python tools/rebuild_from_git.py --vault-dir D:\\MemoryVault\\zyren-memory-vault --output-db restored.db
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

DEFAULT_MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def replay_vault(vault_dir: Path, output_db: Path, migrations_dir: Path) -> dict[str, int]:
    if not vault_dir.exists():
        raise FileNotFoundError(f"Vault directory not found: {vault_dir}")
    if not migrations_dir.exists():
        raise FileNotFoundError(f"Migrations directory not found: {migrations_dir}")

    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    conn.execute("PRAGMA foreign_keys = ON;")
    migration_files = sorted(migrations_dir.glob("*.sql")) if migrations_dir.is_dir() else [migrations_dir]
    for mig in migration_files:
        conn.executescript(mig.read_text(encoding="utf-8"))

    deltas_root = vault_dir / "deltas"
    delta_files = sorted(deltas_root.rglob("*.jsonl")) if deltas_root.exists() else []

    episodes_count = 0
    facts_inserted = 0
    facts_updated = 0
    style_profiles_replayed = 0
    style_exemplars_replayed = 0
    style_configs_replayed = 0

    with conn:
        for delta_file in delta_files:
            for line_no, raw_line in enumerate(
                delta_file.read_text(encoding="utf-8").splitlines(), start=1
            ):
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    envelope = json.loads(line)
                except json.JSONDecodeError as exc:
                    raise ValueError(f"Invalid JSON in {delta_file}:{line_no}: {exc}") from exc

                rtype = envelope.get("record_type")
                d = envelope.get("data", {})

                if rtype == "episode":
                    conn.execute(
                        """
                        INSERT INTO episodes
                          (id, conversation_id, ts, channel, space, role, content, privacy_tier,
                           consolidated, metadata_json, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                          conversation_id = COALESCE(excluded.conversation_id, episodes.conversation_id),
                          consolidated = excluded.consolidated,
                          metadata_json = excluded.metadata_json,
                          updated_at = excluded.updated_at
                        """,
                        (
                            d["id"],
                            d.get("conversationId", d.get("conversation_id")),
                            d["ts"],
                            d["channel"],
                            d.get("space", "general"),
                            d["role"],
                            d["content"],
                            d.get("privacyTier", d.get("privacy_tier", "assistant_safe")),
                            int(d.get("consolidated", 0)),
                            d.get("metadataJson", d.get("metadata_json")),
                            d["updatedAt"] if "updatedAt" in d else d["updated_at"],
                        ),
                    )
                    episodes_count += 1

                elif rtype == "fact":
                    existing = conn.execute(
                        "SELECT id FROM facts WHERE id = ? LIMIT 1", (d["id"],)
                    ).fetchone()
                    if existing is None:
                        conn.execute(
                            """
                            INSERT INTO facts
                              (id, idempotency_key, space, fact, fact_norm, keywords_bi,
                               epistemic_class, confidence, importance, privacy_tier,
                               source_episode_id, evidence_quote, valid_from, valid_to,
                               recorded_at, superseded_by, active, is_top, pinned_at,
                               archived, archived_at, archived_by, archive_reason, state_key,
                               version, schema_version, metadata_json, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT(idempotency_key) DO NOTHING
                            """,
                            (
                                d["id"],
                                d.get("idempotencyKey", d.get("idempotency_key")),
                                d.get("space", "general"),
                                d["fact"],
                                d.get("factNorm", d.get("fact_norm", d["fact"].lower())),
                                d.get("keywordsBi", d.get("keywords_bi", "")),
                                d.get("epistemicClass", d.get("epistemic_class", "direct_user_claim")),
                                float(d.get("confidence", 0.9)),
                                int(d.get("importance", 3)),
                                d.get("privacyTier", d.get("privacy_tier", "assistant_safe")),
                                d.get("sourceEpisodeId", d.get("source_episode_id")),
                                d.get("evidenceQuote", d.get("evidence_quote")),
                                d.get("validFrom", d.get("valid_from")),
                                d.get("validTo", d.get("valid_to")),
                                d.get("recordedAt", d.get("recorded_at")),
                                d.get("supersededBy", d.get("superseded_by")),
                                int(d.get("active", 1)),
                                int(d.get("isTop", d.get("is_top", 0))),
                                d.get("pinnedAt", d.get("pinned_at")),
                                int(d.get("archived", 0)),
                                d.get("archivedAt", d.get("archived_at")),
                                d.get("archivedBy", d.get("archived_by")),
                                d.get("archiveReason", d.get("archive_reason")),
                                d.get("stateKey", d.get("state_key")),
                                int(d.get("version", 1)),
                                int(d.get("schemaVersion", d.get("schema_version", 1))),
                                d.get("metadataJson", d.get("metadata_json")),
                                d.get("updatedAt", d.get("updated_at")),
                            ),
                        )
                        facts_inserted += 1
                    else:
                        conn.execute(
                            """
                            UPDATE facts
                            SET active = ?, is_top = ?, pinned_at = ?,
                                archived = ?, archived_at = ?, archived_by = ?, archive_reason = ?, state_key = ?,
                                valid_to = ?, superseded_by = ?,
                                version = ?, metadata_json = ?, updated_at = ?
                            WHERE id = ?
                            """,
                            (
                                int(d.get("active", 1)),
                                int(d.get("isTop", d.get("is_top", 0))),
                                d.get("pinnedAt", d.get("pinned_at")),
                                int(d.get("archived", 0)),
                                d.get("archivedAt", d.get("archived_at")),
                                d.get("archivedBy", d.get("archived_by")),
                                d.get("archiveReason", d.get("archive_reason")),
                                d.get("stateKey", d.get("state_key")),
                                d.get("validTo", d.get("valid_to")),
                                d.get("supersededBy", d.get("superseded_by")),
                                int(d.get("version", 1)),
                                d.get("metadataJson", d.get("metadata_json")),
                                d.get("updatedAt", d.get("updated_at")),
                                d["id"],
                            ),
                        )
                        facts_updated += 1

                elif rtype == "style_profile":
                    conn.execute(
                        """
                        INSERT INTO style_profiles
                          (id, version, status, blueprint_json, manual_overrides_md, base_prompt,
                           source_sample_count, created_by, created_at, updated_at, archived, archived_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                          status = excluded.status,
                          blueprint_json = excluded.blueprint_json,
                          manual_overrides_md = excluded.manual_overrides_md,
                          base_prompt = excluded.base_prompt,
                          source_sample_count = excluded.source_sample_count,
                          updated_at = excluded.updated_at,
                          archived = excluded.archived,
                          archived_at = excluded.archived_at
                        """,
                        (
                            d["id"],
                            int(d.get("version", 1)),
                            d.get("status", "active"),
                            d.get("blueprintJson", d.get("blueprint_json", "{}")),
                            d.get("manualOverridesMd", d.get("manual_overrides_md", "")),
                            d.get("basePrompt", d.get("base_prompt", "")),
                            int(d.get("sourceSampleCount", d.get("source_sample_count", 0))),
                            d.get("createdBy", d.get("created_by", "import")),
                            d.get("createdAt", d.get("created_at")),
                            d.get("updatedAt", d.get("updated_at")),
                            int(d.get("archived", 0)),
                            d.get("archivedAt", d.get("archived_at")),
                        ),
                    )
                    style_profiles_replayed += 1

                elif rtype == "style_exemplar":
                    conn.execute(
                        """
                        INSERT INTO style_exemplars
                          (id, origin_hash, lang, source_channel, cleaned_text, generic_ai_contrast,
                           ide_safe, locked_by_user, score, archived, archived_at, draft_profile_id, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(origin_hash) DO UPDATE SET
                          cleaned_text = excluded.cleaned_text,
                          generic_ai_contrast = excluded.generic_ai_contrast,
                          ide_safe = excluded.ide_safe,
                          locked_by_user = excluded.locked_by_user,
                          score = excluded.score,
                          archived = excluded.archived,
                          archived_at = excluded.archived_at,
                          draft_profile_id = excluded.draft_profile_id,
                          updated_at = excluded.updated_at
                        """,
                        (
                            d["id"],
                            d.get("originHash", d.get("origin_hash")),
                            d.get("lang", "ar_en"),
                            d.get("sourceChannel", d.get("source_channel", "pwa")),
                            d.get("cleanedText", d.get("cleaned_text", "")),
                            d.get("genericAiContrast", d.get("generic_ai_contrast", "")),
                            int(d.get("ideSafe", d.get("ide_safe", 0))),
                            int(d.get("lockedByUser", d.get("locked_by_user", 0))),
                            float(d.get("score", 0.85)),
                            int(d.get("archived", 0)),
                            d.get("archivedAt", d.get("archived_at")),
                            d.get("draftProfileId", d.get("draft_profile_id")),
                            d.get("createdAt", d.get("created_at")),
                            d.get("updatedAt", d.get("updated_at")),
                        ),
                    )
                    style_exemplars_replayed += 1

                elif rtype == "style_config":
                    updated_at = d.get("versionUpdatedAt") or d.get("lastSyncAt") or "2026-01-01T00:00:00.000Z"
                    conn.execute(
                        """
                        INSERT INTO meta_state (key, value, updated_at)
                        VALUES ('style_config_v1', ?, ?)
                        ON CONFLICT(key) DO UPDATE SET
                          value = excluded.value,
                          updated_at = excluded.updated_at
                        """,
                        (json.dumps(d, ensure_ascii=False), updated_at),
                    )
                    style_configs_replayed += 1

        profile_file = vault_dir / "PROFILE_ANCHOR.md"
        profile_loaded = 0
        if profile_file.exists():
            md = profile_file.read_text(encoding="utf-8").strip()
            active_cnt = conn.execute(
                "SELECT COUNT(*) FROM facts WHERE active = 1"
            ).fetchone()[0]
            conn.execute(
                """
                INSERT INTO profile (key, markdown, source_fact_count, version, updated_at)
                VALUES ('living_profile', ?, ?, 1, datetime('now'))
                ON CONFLICT(key) DO UPDATE SET
                  markdown = excluded.markdown,
                  source_fact_count = excluded.source_fact_count,
                  updated_at = excluded.updated_at
                """,
                (md, active_cnt),
            )
            profile_loaded = 1

    # Verify FTS5 integrity after replay
    conn.execute("INSERT INTO facts_fts(facts_fts) VALUES('integrity-check');")
    total_facts = conn.execute("SELECT COUNT(*) FROM facts").fetchone()[0]
    active_facts = conn.execute("SELECT COUNT(*) FROM facts WHERE active = 1").fetchone()[0]
    total_episodes = conn.execute("SELECT COUNT(*) FROM episodes").fetchone()[0]
    conn.close()

    return {
        "delta_files": len(delta_files),
        "episodes_replayed": episodes_count,
        "facts_inserted": facts_inserted,
        "facts_updated": facts_updated,
        "style_profiles_replayed": style_profiles_replayed,
        "style_exemplars_replayed": style_exemplars_replayed,
        "style_configs_replayed": style_configs_replayed,
        "total_facts": total_facts,
        "active_facts": active_facts,
        "total_episodes": total_episodes,
        "profile_loaded": profile_loaded,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Rebuild ŽYREN AI Companion SQLite + FTS5 DB from sovereign Git plaintext vault."
    )
    parser.add_argument("--vault-dir", required=True, type=Path, help="Path to local zyren-memory-vault clone")
    parser.add_argument("--output-db", required=True, type=Path, help="Output SQLite database file path")
    parser.add_argument(
        "--schema",
        type=Path,
        default=DEFAULT_MIGRATIONS_DIR,
        help="Path to migrations/ directory or single .sql schema file",
    )
    args = parser.parse_args()

    stats = replay_vault(args.vault_dir, args.output_db, args.schema)
    print(json.dumps({"status": "ok", "output_db": str(args.output_db), **stats}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
