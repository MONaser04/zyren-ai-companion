/**
 * Cloudflare D1 SQLite Adapter implementing MemoryStore (Port 1)
 * - Uses atomic `INSERT ... ON CONFLICT DO NOTHING` + `meta.changes === 1`
 * - Minimal writes, safe FTS5 sanitization, D1 daily rows_written tracking
 */

import type {
  ArchiveActor,
  ConversationRecord,
  EpisodeRecord,
  FactRecord,
  HarnessCheckpointRecord,
  MemoryStore,
  PendingDiffRecord,
  ProfileAnchor,
  StyleExemplarRecord,
  StyleIntakeRecord,
  StyleLang,
  StyleProfileRecord,
  StyleProfileStatus,
  VectorShardRecord,
} from "./ports";

/** Sanitize user query into safe SQLite FTS5 match syntax (prevents syntax injection). */
export function sanitizeFtsQuery(raw: string): string {
  const tokens = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !/^(and|or|not|near)$/i.test(t));

  if (tokens.length === 0) return "";
  const unique = Array.from(new Set(tokens)).slice(0, 12);
  return unique.map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ");
}

function toUint8Array(val: unknown): Uint8Array {
  if (val instanceof Uint8Array) return val;
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  if (Array.isArray(val)) return Uint8Array.from(val as number[]);
  if (typeof val === "string") {
    const bin = atob(val);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(0);
}

function rowToConversation(r: Record<string, unknown>): ConversationRecord {
  return {
    id: String(r.id),
    title: String(r.title),
    space: String(r.space ?? "general"),
    summaryMd: typeof r.summary_md === "string" ? r.summary_md : "",
    compactedUpToTs: r.compacted_up_to_ts == null ? null : String(r.compacted_up_to_ts),
    compactedCount: Number(r.compacted_count ?? 0),
    archived: Number(r.archived ?? 0),
    archivedAt: r.archived_at == null ? null : String(r.archived_at),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function rowToEpisode(r: Record<string, unknown>): EpisodeRecord {
  return {
    id: String(r.id),
    conversationId: r.conversation_id == null ? null : String(r.conversation_id),
    ts: String(r.ts),
    channel: String(r.channel) as EpisodeRecord["channel"],
    space: String(r.space),
    role: String(r.role) as EpisodeRecord["role"],
    content: String(r.content),
    privacyTier: String(r.privacy_tier) as EpisodeRecord["privacyTier"],
    consolidated: Number(r.consolidated ?? 0),
    archived: Number(r.archived ?? 0),
    archivedAt: r.archived_at == null ? null : String(r.archived_at),
    metadataJson: r.metadata_json == null ? null : String(r.metadata_json),
    updatedAt: String(r.updated_at),
  };
}

function rowToFact(r: Record<string, unknown>): FactRecord {
  return {
    id: String(r.id),
    idempotencyKey: String(r.idempotency_key),
    space: String(r.space),
    fact: String(r.fact),
    factNorm: String(r.fact_norm),
    keywordsBi: String(r.keywords_bi),
    epistemicClass: String(r.epistemic_class) as FactRecord["epistemicClass"],
    confidence: Number(r.confidence ?? 0.9),
    importance: Number(r.importance ?? 3),
    privacyTier: String(r.privacy_tier) as FactRecord["privacyTier"],
    sourceEpisodeId: r.source_episode_id == null ? null : String(r.source_episode_id),
    evidenceQuote: r.evidence_quote == null ? null : String(r.evidence_quote),
    validFrom: String(r.valid_from),
    validTo: r.valid_to == null ? null : String(r.valid_to),
    recordedAt: String(r.recorded_at),
    supersededBy: r.superseded_by == null ? null : String(r.superseded_by),
    active: Number(r.active ?? 1),
    isTop: Number(r.is_top ?? 0),
    pinnedAt: r.pinned_at == null ? null : String(r.pinned_at),
    archived: Number(r.archived ?? 0),
    archivedAt: r.archived_at == null ? null : String(r.archived_at),
    archivedBy: (r.archived_by == null ? null : String(r.archived_by)) as ArchiveActor | null,
    archiveReason: r.archive_reason == null ? null : String(r.archive_reason),
    stateKey: r.state_key == null ? null : String(r.state_key),
    version: Number(r.version ?? 1),
    schemaVersion: Number(r.schema_version ?? 1),
    metadataJson: r.metadata_json == null ? null : String(r.metadata_json),
    updatedAt: String(r.updated_at),
  };
}

function rowToDiff(r: Record<string, unknown>): PendingDiffRecord {
  return {
    id: String(r.id),
    kind: String(r.kind) as PendingDiffRecord["kind"],
    oldFactId: r.old_fact_id == null ? null : String(r.old_fact_id),
    proposedFact: String(r.proposed_fact),
    proposedSpace: String(r.proposed_space),
    proposedKeywords: String(r.proposed_keywords ?? ""),
    reason: String(r.reason),
    status: String(r.status) as PendingDiffRecord["status"],
    createdAt: String(r.created_at),
    resolvedAt: r.resolved_at == null ? null : String(r.resolved_at),
  };
}

function rowToStyleProfile(r: Record<string, unknown>): StyleProfileRecord {
  return {
    id: String(r.id),
    version: Number(r.version ?? 1),
    status: String(r.status) as StyleProfileStatus,
    blueprintJson: String(r.blueprint_json ?? "{}"),
    manualOverridesMd: String(r.manual_overrides_md ?? ""),
    basePrompt: String(r.base_prompt ?? ""),
    sourceSampleCount: Number(r.source_sample_count ?? 0),
    createdBy: String(r.created_by ?? "auto_sync") as StyleProfileRecord["createdBy"],
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    archived: Number(r.archived ?? 0),
    archivedAt: r.archived_at == null ? null : String(r.archived_at),
  };
}

function rowToStyleExemplar(r: Record<string, unknown>): StyleExemplarRecord {
  return {
    id: String(r.id),
    originHash: String(r.origin_hash),
    lang: String(r.lang) as StyleLang,
    sourceChannel: String(r.source_channel) as StyleExemplarRecord["sourceChannel"],
    cleanedText: String(r.cleaned_text),
    genericAiContrast: String(r.generic_ai_contrast ?? ""),
    ideSafe: Number(r.ide_safe ?? 0),
    lockedByUser: Number(r.locked_by_user ?? 0),
    score: Number(r.score ?? 0.8),
    archived: Number(r.archived ?? 0),
    archivedAt: r.archived_at == null ? null : String(r.archived_at),
    draftProfileId: r.draft_profile_id == null ? null : String(r.draft_profile_id),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function rowToStyleIntake(r: Record<string, unknown>): StyleIntakeRecord {
  return {
    id: String(r.id),
    contentHash: String(r.content_hash),
    harness: String(r.harness),
    workspace: String(r.workspace),
    lang: String(r.lang) as StyleLang,
    text: String(r.text),
    consumed: Number(r.consumed ?? 0),
    archived: Number(r.archived ?? 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export class D1MemoryStore implements MemoryStore {
  private trackedWrites = 0;

  constructor(private readonly db: D1Database) {}

  private recordRowsWritten(meta: D1Result["meta"] | undefined): void {
    const written = Number(meta?.rows_written ?? 0);
    if (written > 0) this.trackedWrites += written;
  }

  /** Flush tracked D1 rows_written into meta_state once per request/batch. */
  async flushDailyWriteMeter(nowIso: string): Promise<number> {
    const dateYmd = nowIso.slice(0, 10);
    const key = `d1_writes_${dateYmd}`;
    const current = await this.getDailyWriteCount(dateYmd);
    if (this.trackedWrites <= 0) return current;
    const nextTotal = current + this.trackedWrites;
    this.trackedWrites = 0;
    await this.setMeta(key, String(nextTotal), nowIso);
    return nextTotal;
  }

  async claimRequest(requestId: string, nowIso: string): Promise<boolean> {
    const res = await this.db
      .prepare(
        "INSERT INTO processed_requests (request_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING"
      )
      .bind(requestId, nowIso)
      .run();
    this.recordRowsWritten(res.meta);
    return Number(res.meta?.changes ?? 0) >= 1;
  }

  async createConversation(conv: ConversationRecord): Promise<void> {
    const res = await this.db
      .prepare(
        `INSERT INTO conversations (id, title, space, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`
      )
      .bind(conv.id, conv.title, conv.space, conv.createdAt, conv.updatedAt)
      .run();
    this.recordRowsWritten(res.meta);
  }

  async listConversations(limit = 50, includeArchived = false): Promise<ConversationRecord[]> {
    const sql = includeArchived
      ? "SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ?"
      : "SELECT * FROM conversations WHERE archived = 0 ORDER BY updated_at DESC LIMIT ?";
    const res = await this.db.prepare(sql).bind(limit).all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToConversation);
  }

  async listArchivedConversations(limit = 50): Promise<ConversationRecord[]> {
    const res = await this.db
      .prepare("SELECT * FROM conversations WHERE archived = 1 ORDER BY archived_at DESC, updated_at DESC LIMIT ?")
      .bind(limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToConversation);
  }

  async getConversation(id: string): Promise<ConversationRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM conversations WHERE id = ? LIMIT 1")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? rowToConversation(row) : null;
  }

  async updateConversation(
    id: string,
    fields: { title?: string; updatedAt: string }
  ): Promise<void> {
    if (fields.title !== undefined) {
      const res = await this.db
        .prepare("UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?")
        .bind(fields.title, fields.updatedAt, id)
        .run();
      this.recordRowsWritten(res.meta);
    } else {
      const res = await this.db
        .prepare("UPDATE conversations SET updated_at = ? WHERE id = ?")
        .bind(fields.updatedAt, id)
        .run();
      this.recordRowsWritten(res.meta);
    }
  }

  async updateConversationCompaction(
    id: string,
    summaryMd: string,
    compactedUpToTs: string,
    compactedCount: number,
    updatedAt: string
  ): Promise<void> {
    const res = await this.db
      .prepare(
        `UPDATE conversations
         SET summary_md = ?, compacted_up_to_ts = ?, compacted_count = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(summaryMd, compactedUpToTs, compactedCount, updatedAt, id)
      .run();
    this.recordRowsWritten(res.meta);
  }

  async rewindConversationFromEpisode(
    conversationId: string,
    episodeId: string,
    nowIso = new Date().toISOString()
  ): Promise<{ archivedCount: number }> {
    const target = await this.db
      .prepare("SELECT rowid FROM episodes WHERE id = ? AND conversation_id = ? AND archived = 0 LIMIT 1")
      .bind(episodeId, conversationId)
      .first<{ rowid: number }>();
    if (!target || typeof target.rowid !== "number") return { archivedCount: 0 };

    // Zero-Delete Policy: soft-archive rewound turns instead of hard DELETE!
    const res = await this.db
      .prepare(
        "UPDATE episodes SET archived = 1, archived_at = ?, updated_at = ? WHERE conversation_id = ? AND rowid >= ? AND archived = 0"
      )
      .bind(nowIso, nowIso, conversationId, target.rowid)
      .run();
    this.recordRowsWritten(res.meta);
    return { archivedCount: Number(res.meta?.changes ?? 0) };
  }

  async archiveConversation(id: string, nowIso: string): Promise<boolean> {
    // Zero-Delete Policy: archive thread reversibly while keeping all episodes & memories intact
    const res = await this.db
      .prepare(
        "UPDATE conversations SET archived = 1, archived_at = ?, updated_at = ? WHERE id = ? AND archived = 0"
      )
      .bind(nowIso, nowIso, id)
      .run();
    this.recordRowsWritten(res.meta);
    return Number(res.meta?.changes ?? 0) >= 1;
  }

  async restoreConversation(id: string, nowIso: string): Promise<boolean> {
    const res = await this.db
      .prepare(
        "UPDATE conversations SET archived = 0, archived_at = NULL, updated_at = ? WHERE id = ? AND archived = 1"
      )
      .bind(nowIso, id)
      .run();
    this.recordRowsWritten(res.meta);
    return Number(res.meta?.changes ?? 0) >= 1;
  }

  async insertEpisode(ep: EpisodeRecord): Promise<void> {
    const res = await this.db
      .prepare(
        `INSERT INTO episodes
         (id, conversation_id, ts, channel, space, role, content, privacy_tier, consolidated, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`
      )
      .bind(
        ep.id,
        ep.conversationId ?? null,
        ep.ts,
        ep.channel,
        ep.space,
        ep.role,
        ep.content,
        ep.privacyTier,
        ep.consolidated,
        ep.metadataJson ?? null,
        ep.updatedAt
      )
      .run();
    this.recordRowsWritten(res.meta);
  }

  async listConversationEpisodes(
    conversationId: string,
    limit = 100
  ): Promise<EpisodeRecord[]> {
    const res = await this.db
      .prepare(
        "SELECT * FROM episodes WHERE conversation_id = ? AND archived = 0 ORDER BY ts ASC LIMIT ?"
      )
      .bind(conversationId, limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToEpisode);
  }

  async listRecentEpisodes(
    limit: number,
    space?: string,
    includePrivate = false
  ): Promise<EpisodeRecord[]> {
    const clauses: string[] = ["archived = 0"];
    const params: unknown[] = [];
    if (space) {
      clauses.push("space = ?");
      params.push(space);
    }
    if (!includePrivate) {
      clauses.push("privacy_tier = 'assistant_safe'");
    }
    const where = `WHERE ${clauses.join(" AND ")}`;
    params.push(limit);

    const res = await this.db
      .prepare(`SELECT * FROM episodes ${where} ORDER BY ts DESC LIMIT ?`)
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToEpisode).reverse();
  }

  async listUnconsolidatedEpisodes(limit: number): Promise<EpisodeRecord[]> {
    const res = await this.db
      .prepare(
        "SELECT * FROM episodes WHERE consolidated = 0 AND archived = 0 AND privacy_tier = 'assistant_safe' ORDER BY ts ASC LIMIT ?"
      )
      .bind(limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToEpisode);
  }

  async markEpisodesConsolidated(ids: string[], nowIso: string): Promise<void> {
    if (ids.length === 0) return;
    const stmts = ids.map((id) =>
      this.db
        .prepare("UPDATE episodes SET consolidated = 1, updated_at = ? WHERE id = ?")
        .bind(nowIso, id)
    );
    const results = await this.db.batch(stmts);
    for (const r of results) this.recordRowsWritten(r.meta);
  }

  async listEpisodesSince(sinceIso: string, limit: number): Promise<EpisodeRecord[]> {
    const res = await this.db
      .prepare("SELECT * FROM episodes WHERE updated_at > ? ORDER BY ts ASC LIMIT ?")
      .bind(sinceIso, limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToEpisode);
  }

  async insertFact(fact: FactRecord): Promise<{ inserted: boolean }> {
    const res = await this.db
      .prepare(
        `INSERT INTO facts
         (id, idempotency_key, space, fact, fact_norm, keywords_bi, epistemic_class,
          confidence, importance, privacy_tier, source_episode_id, evidence_quote,
          valid_from, valid_to, recorded_at, superseded_by, active, is_top, pinned_at,
          archived, archived_at, archived_by, archive_reason, state_key, version,
          schema_version, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(idempotency_key) DO NOTHING`
      )
      .bind(
        fact.id,
        fact.idempotencyKey,
        fact.space,
        fact.fact,
        fact.factNorm,
        fact.keywordsBi,
        fact.epistemicClass,
        fact.confidence,
        fact.importance,
        fact.privacyTier,
        fact.sourceEpisodeId ?? null,
        fact.evidenceQuote ?? null,
        fact.validFrom,
        fact.validTo ?? null,
        fact.recordedAt,
        fact.supersededBy ?? null,
        fact.active,
        fact.isTop ? 1 : 0,
        fact.pinnedAt ?? null,
        fact.archived ? 1 : 0,
        fact.archivedAt ?? null,
        fact.archivedBy ?? null,
        fact.archiveReason ?? null,
        fact.stateKey ?? null,
        fact.version,
        fact.schemaVersion,
        fact.metadataJson ?? null,
        fact.updatedAt
      )
      .run();
    this.recordRowsWritten(res.meta);
    return { inserted: Number(res.meta?.changes ?? 0) >= 1 };
  }

  async getFactById(id: string): Promise<FactRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM facts WHERE id = ? LIMIT 1")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? rowToFact(row) : null;
  }

  async getActiveFactByStateKey(stateKey: string): Promise<FactRecord | null> {
    const row = await this.db
      .prepare(
        "SELECT * FROM facts WHERE state_key = ? AND active = 1 AND archived = 0 ORDER BY updated_at DESC LIMIT 1"
      )
      .bind(stateKey)
      .first<Record<string, unknown>>();
    return row ? rowToFact(row) : null;
  }

  async listActiveProjectStates(limit = 20): Promise<FactRecord[]> {
    const res = await this.db
      .prepare(
        "SELECT * FROM facts WHERE state_key LIKE 'project_state:%' AND active = 1 AND archived = 0 ORDER BY updated_at DESC LIMIT ?"
      )
      .bind(limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
  }

  async getHarnessCheckpoint(sessionKey: string): Promise<HarnessCheckpointRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM harness_checkpoints WHERE session_key = ? LIMIT 1")
      .bind(sessionKey)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      sessionKey: String(row.session_key),
      harness: String(row.harness),
      workspace: String(row.workspace),
      lastCheckpointAt: String(row.last_checkpoint_at),
      lastTurnCount: Number(row.last_turn_count ?? 0),
      lastDigestHash: String(row.last_digest_hash),
      updatedAt: String(row.updated_at),
    };
  }

  async saveHarnessCheckpoint(cp: HarnessCheckpointRecord): Promise<void> {
    const res = await this.db
      .prepare(
        `INSERT INTO harness_checkpoints
         (session_key, harness, workspace, last_checkpoint_at, last_turn_count, last_digest_hash, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_key) DO UPDATE SET
           harness = excluded.harness,
           workspace = excluded.workspace,
           last_checkpoint_at = excluded.last_checkpoint_at,
           last_turn_count = excluded.last_turn_count,
           last_digest_hash = excluded.last_digest_hash,
           updated_at = excluded.updated_at`
      )
      .bind(
        cp.sessionKey,
        cp.harness,
        cp.workspace,
        cp.lastCheckpointAt,
        cp.lastTurnCount,
        cp.lastDigestHash,
        cp.updatedAt
      )
      .run();
    this.recordRowsWritten(res.meta);
  }

  async listActiveFacts(opts?: {
    space?: string;
    includePrivate?: boolean;
    limit?: number;
  }): Promise<FactRecord[]> {
    const clauses: string[] = ["active = 1", "archived = 0"];
    const params: unknown[] = [];
    if (opts?.space) {
      clauses.push("space = ?");
      params.push(opts.space);
    }
    if (!opts?.includePrivate) {
      clauses.push("privacy_tier = 'assistant_safe'");
    }
    params.push(opts?.limit ?? 200);
    const res = await this.db
      .prepare(
        `SELECT * FROM facts WHERE ${clauses.join(" AND ")} ORDER BY is_top DESC, importance DESC, updated_at DESC LIMIT ?`
      )
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
  }

  async listTopRules(opts?: { includePrivate?: boolean; limit?: number }): Promise<FactRecord[]> {
    const clauses: string[] = ["active = 1", "archived = 0", "is_top = 1"];
    const params: unknown[] = [];
    if (!opts?.includePrivate) {
      clauses.push("privacy_tier = 'assistant_safe'");
    }
    params.push(opts?.limit ?? 25);
    const res = await this.db
      .prepare(
        `SELECT * FROM facts WHERE ${clauses.join(" AND ")} ORDER BY pinned_at DESC, updated_at DESC LIMIT ?`
      )
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
  }

  async listArchivedFacts(opts?: {
    query?: string;
    space?: string;
    limit?: number;
  }): Promise<FactRecord[]> {
    const limit = opts?.limit ?? 100;
    const rawQuery = (opts?.query ?? "").trim();
    if (rawQuery) {
      const sanitized = sanitizeFtsQuery(rawQuery);
      if (sanitized) {
        const clauses: string[] = ["facts_fts MATCH ?", "f.archived = 1"];
        const params: unknown[] = [sanitized];
        if (opts?.space) {
          clauses.push("f.space = ?");
          params.push(opts.space);
        }
        params.push(limit);
        const res = await this.db
          .prepare(
            `SELECT f.*
             FROM facts_fts
             JOIN facts f ON f.rowid = facts_fts.rowid
             WHERE ${clauses.join(" AND ")}
             ORDER BY bm25(facts_fts) ASC
             LIMIT ?`
          )
          .bind(...params)
          .all();
        const ftsHits = ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
        if (ftsHits.length > 0) return ftsHits;
      }
      const like = `%${rawQuery.toLowerCase()}%`;
      const clauses: string[] = ["archived = 1", "(fact_norm LIKE ? OR LOWER(keywords_bi) LIKE ?)"];
      const params: unknown[] = [like, like];
      if (opts?.space) {
        clauses.push("space = ?");
        params.push(opts.space);
      }
      params.push(limit);
      const res = await this.db
        .prepare(
          `SELECT * FROM facts WHERE ${clauses.join(" AND ")} ORDER BY archived_at DESC, updated_at DESC LIMIT ?`
        )
        .bind(...params)
        .all();
      return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
    }

    const clauses: string[] = ["archived = 1"];
    const params: unknown[] = [];
    if (opts?.space) {
      clauses.push("space = ?");
      params.push(opts.space);
    }
    params.push(limit);
    const res = await this.db
      .prepare(
        `SELECT * FROM facts WHERE ${clauses.join(" AND ")} ORDER BY archived_at DESC, updated_at DESC LIMIT ?`
      )
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
  }

  async countArchivedFacts(): Promise<number> {
    const row = await this.db
      .prepare("SELECT COUNT(*) as cnt FROM facts WHERE archived = 1")
      .first<{ cnt?: number }>();
    return Number(row?.cnt ?? 0);
  }

  async setFactTopStatus(
    factId: string,
    isTop: boolean,
    nowIso: string
  ): Promise<FactRecord | null> {
    const existing = await this.getFactById(factId);
    if (!existing || existing.active !== 1 || existing.archived === 1) return null;

    // Does NOT update fact_norm/keywords_bi -> 0 FTS5 re-index writes!
    // Unpinning ONLY removes Top Rule status; NEVER deletes or archives the memory!
    const nextPinnedAt = isTop ? nowIso : null;
    const res = await this.db
      .prepare(
        `UPDATE facts
         SET is_top = ?, pinned_at = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND active = 1 AND archived = 0`
      )
      .bind(isTop ? 1 : 0, nextPinnedAt, nowIso, factId)
      .run();
    this.recordRowsWritten(res.meta);
    return {
      ...existing,
      isTop: isTop ? 1 : 0,
      pinnedAt: nextPinnedAt,
      version: existing.version + 1,
      updatedAt: nowIso,
    };
  }

  async archiveFact(
    factId: string,
    opts: { by: ArchiveActor; reason?: string; nowIso: string }
  ): Promise<FactRecord | null> {
    const existing = await this.getFactById(factId);
    if (!existing) return null;
    if (existing.archived === 1) return existing;

    // Preserve whether this fact was a Top Rule inside metadata_json for easy re-pinning on restore
    let metaObj: Record<string, unknown> = {};
    if (existing.metadataJson) {
      try {
        const parsed = JSON.parse(existing.metadataJson);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          metaObj = parsed as Record<string, unknown>;
        }
      } catch {
        metaObj = {};
      }
    }
    if (existing.isTop === 1) metaObj.wasTop = true;
    const nextMeta = Object.keys(metaObj).length > 0 ? JSON.stringify(metaObj) : existing.metadataJson ?? null;
    const cleanReason = (opts.reason ?? "").trim().slice(0, 240) || null;

    const res = await this.db
      .prepare(
        `UPDATE facts
         SET active = 0, is_top = 0, pinned_at = NULL, archived = 1,
             archived_at = ?, archived_by = ?, archive_reason = ?,
             valid_to = COALESCE(valid_to, ?), metadata_json = ?,
             version = version + 1, updated_at = ?
         WHERE id = ?`
      )
      .bind(opts.nowIso, opts.by, cleanReason, opts.nowIso, nextMeta, opts.nowIso, factId)
      .run();
    this.recordRowsWritten(res.meta);
    return {
      ...existing,
      active: 0,
      isTop: 0,
      pinnedAt: null,
      archived: 1,
      archivedAt: opts.nowIso,
      archivedBy: opts.by,
      archiveReason: cleanReason,
      validTo: existing.validTo ?? opts.nowIso,
      metadataJson: nextMeta,
      version: existing.version + 1,
      updatedAt: opts.nowIso,
    };
  }

  async restoreFact(
    factId: string,
    opts: { restoreTop?: boolean; nowIso: string }
  ): Promise<FactRecord | null> {
    const existing = await this.getFactById(factId);
    if (!existing) return null;

    const nextTop = opts.restoreTop ? 1 : 0;
    const nextPinnedAt = opts.restoreTop ? opts.nowIso : null;
    const res = await this.db
      .prepare(
        `UPDATE facts
         SET active = 1, archived = 0, archived_at = NULL, archived_by = NULL,
             archive_reason = NULL, valid_to = NULL, superseded_by = NULL,
             is_top = ?, pinned_at = ?, version = version + 1, updated_at = ?
         WHERE id = ?`
      )
      .bind(nextTop, nextPinnedAt, opts.nowIso, factId)
      .run();
    this.recordRowsWritten(res.meta);
    return {
      ...existing,
      active: 1,
      archived: 0,
      archivedAt: null,
      archivedBy: null,
      archiveReason: null,
      validTo: null,
      supersededBy: null,
      isTop: nextTop,
      pinnedAt: nextPinnedAt,
      version: existing.version + 1,
      updatedAt: opts.nowIso,
    };
  }

  async listFactsSince(sinceIso: string, limit: number): Promise<FactRecord[]> {
    const res = await this.db
      .prepare("SELECT * FROM facts WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?")
      .bind(sinceIso, limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
  }

  async searchFactsFts(
    query: string,
    opts?: { space?: string; includePrivate?: boolean; limit?: number }
  ): Promise<FactRecord[]> {
    const sanitized = sanitizeFtsQuery(query);
    if (!sanitized) return [];

    const clauses: string[] = ["facts_fts MATCH ?", "f.active = 1", "f.archived = 0"];
    const params: unknown[] = [sanitized];
    if (opts?.space) {
      clauses.push("f.space = ?");
      params.push(opts.space);
    }
    if (!opts?.includePrivate) {
      clauses.push("f.privacy_tier = 'assistant_safe'");
    }
    params.push(opts?.limit ?? 15);

    const res = await this.db
      .prepare(
        `SELECT f.*
         FROM facts_fts
         JOIN facts f ON f.rowid = facts_fts.rowid
         WHERE ${clauses.join(" AND ")}
         ORDER BY bm25(facts_fts) ASC
         LIMIT ?`
      )
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
  }

  async supersedeFact(
    oldFactId: string,
    newFact: FactRecord,
    nowIso: string
  ): Promise<{ superseded: boolean }> {
    const insertStmt = this.db
      .prepare(
        `INSERT INTO facts
         (id, idempotency_key, space, fact, fact_norm, keywords_bi, epistemic_class,
          confidence, importance, privacy_tier, source_episode_id, evidence_quote,
          valid_from, valid_to, recorded_at, superseded_by, active, is_top, pinned_at,
          archived, archived_at, archived_by, archive_reason, state_key, version,
          schema_version, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(idempotency_key) DO NOTHING`
      )
      .bind(
        newFact.id,
        newFact.idempotencyKey,
        newFact.space,
        newFact.fact,
        newFact.factNorm,
        newFact.keywordsBi,
        newFact.epistemicClass,
        newFact.confidence,
        newFact.importance,
        newFact.privacyTier,
        newFact.sourceEpisodeId ?? null,
        newFact.evidenceQuote ?? null,
        newFact.validFrom,
        newFact.validTo ?? null,
        newFact.recordedAt,
        newFact.supersededBy ?? null,
        newFact.active,
        newFact.isTop ? 1 : 0,
        newFact.pinnedAt ?? null,
        newFact.archived ? 1 : 0,
        newFact.archivedAt ?? null,
        newFact.archivedBy ?? null,
        newFact.archiveReason ?? null,
        newFact.stateKey ?? null,
        newFact.version,
        newFact.schemaVersion,
        newFact.metadataJson ?? null,
        newFact.updatedAt
      );

    // Note: Does NOT update fact_norm or keywords_bi -> triggers ZERO FTS5 re-index writes!
    const updateOldStmt = this.db
      .prepare(
        `UPDATE facts
         SET active = 0, is_top = 0, pinned_at = NULL, valid_to = ?, superseded_by = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND active = 1`
      )
      .bind(nowIso, newFact.id, nowIso, oldFactId);

    const [insRes, updRes] = await this.db.batch([insertStmt, updateOldStmt]);
    this.recordRowsWritten(insRes.meta);
    this.recordRowsWritten(updRes.meta);
    return { superseded: Number(updRes.meta?.changes ?? 0) >= 1 };
  }

  async deactivateFact(factId: string, nowIso: string): Promise<boolean> {
    const archived = await this.archiveFact(factId, {
      by: "mcp",
      reason: "Deactivated via memory_correct",
      nowIso,
    });
    return Boolean(archived);
  }

  async listSpaces(): Promise<Array<{ space: string; count: number }>> {
    const res = await this.db
      .prepare(
        "SELECT space, COUNT(*) as cnt FROM facts WHERE active = 1 AND archived = 0 GROUP BY space ORDER BY cnt DESC"
      )
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map((r) => ({
      space: String(r.space),
      count: Number(r.cnt ?? 0),
    }));
  }

  async getProfile(): Promise<ProfileAnchor | null> {
    const row = await this.db
      .prepare("SELECT * FROM profile WHERE key = 'living_profile' LIMIT 1")
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      key: String(row.key),
      markdown: String(row.markdown),
      sourceFactCount: Number(row.source_fact_count ?? 0),
      version: Number(row.version ?? 1),
      updatedAt: String(row.updated_at),
    };
  }

  async saveProfile(
    markdown: string,
    sourceFactCount: number,
    nowIso: string
  ): Promise<ProfileAnchor> {
    const existing = await this.getProfile();
    const nextVersion = existing ? existing.version + 1 : 1;
    if (!existing) {
      const res = await this.db
        .prepare(
          "INSERT INTO profile (key, markdown, source_fact_count, version, updated_at) VALUES ('living_profile', ?, ?, ?, ?)"
        )
        .bind(markdown, sourceFactCount, nextVersion, nowIso)
        .run();
      this.recordRowsWritten(res.meta);
    } else if (existing.markdown !== markdown || existing.sourceFactCount !== sourceFactCount) {
      const res = await this.db
        .prepare(
          "UPDATE profile SET markdown = ?, source_fact_count = ?, version = ?, updated_at = ? WHERE key = 'living_profile'"
        )
        .bind(markdown, sourceFactCount, nextVersion, nowIso)
        .run();
      this.recordRowsWritten(res.meta);
    }
    return {
      key: "living_profile",
      markdown,
      sourceFactCount,
      version: nextVersion,
      updatedAt: nowIso,
    };
  }

  async getMeta(key: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT value FROM meta_state WHERE key = ? LIMIT 1")
      .bind(key)
      .first<Record<string, unknown>>();
    return row ? String(row.value) : null;
  }

  async setMeta(key: string, value: string, nowIso: string): Promise<void> {
    const existing = await this.getMeta(key);
    if (existing === value) return; // Avoid redundant D1 write billing!
    if (existing === null) {
      const res = await this.db
        .prepare("INSERT INTO meta_state (key, value, updated_at) VALUES (?, ?, ?)")
        .bind(key, value, nowIso)
        .run();
      this.recordRowsWritten(res.meta);
    } else {
      const res = await this.db
        .prepare("UPDATE meta_state SET value = ?, updated_at = ? WHERE key = ?")
        .bind(value, nowIso, key)
        .run();
      this.recordRowsWritten(res.meta);
    }
  }

  async getDailyWriteCount(dateYmd: string): Promise<number> {
    const raw = await this.getMeta(`d1_writes_${dateYmd}`);
    const parsed = Number.parseInt(raw ?? "0", 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  async listVectorShards(embedModel?: string): Promise<VectorShardRecord[]> {
    const res = embedModel
      ? await this.db
          .prepare("SELECT * FROM vec_shards WHERE embed_model = ? ORDER BY shard_id ASC")
          .bind(embedModel)
          .all()
      : await this.db.prepare("SELECT * FROM vec_shards ORDER BY shard_id ASC").all();

    return ((res.results ?? []) as Record<string, unknown>[]).map((r) => ({
      shardId: Number(r.shard_id),
      embedModel: String(r.embed_model),
      embedDim: Number(r.embed_dim),
      factIds: JSON.parse(String(r.fact_ids_json)) as string[],
      bqBlob: toUint8Array(r.bq_blob),
      updatedAt: String(r.updated_at),
    }));
  }

  async upsertVectorShard(shard: VectorShardRecord): Promise<void> {
    const existing = await this.db
      .prepare("SELECT shard_id FROM vec_shards WHERE shard_id = ? LIMIT 1")
      .bind(shard.shardId)
      .first();

    const factIdsJson = JSON.stringify(shard.factIds);
    if (!existing) {
      const res = await this.db
        .prepare(
          "INSERT INTO vec_shards (shard_id, embed_model, embed_dim, fact_ids_json, bq_blob, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .bind(
          shard.shardId,
          shard.embedModel,
          shard.embedDim,
          factIdsJson,
          shard.bqBlob,
          shard.updatedAt
        )
        .run();
      this.recordRowsWritten(res.meta);
    } else {
      const res = await this.db
        .prepare(
          "UPDATE vec_shards SET embed_model = ?, embed_dim = ?, fact_ids_json = ?, bq_blob = ?, updated_at = ? WHERE shard_id = ?"
        )
        .bind(
          shard.embedModel,
          shard.embedDim,
          factIdsJson,
          shard.bqBlob,
          shard.updatedAt,
          shard.shardId
        )
        .run();
      this.recordRowsWritten(res.meta);
    }
  }

  async clearVectorShards(embedModel?: string): Promise<void> {
    const res = embedModel
      ? await this.db
          .prepare("DELETE FROM vec_shards WHERE embed_model = ?")
          .bind(embedModel)
          .run()
      : await this.db.prepare("DELETE FROM vec_shards").run();
    this.recordRowsWritten(res.meta);
  }

  async insertPendingDiff(diff: PendingDiffRecord): Promise<void> {
    const res = await this.db
      .prepare(
        `INSERT INTO pending_diffs
         (id, kind, old_fact_id, proposed_fact, proposed_space, proposed_keywords, reason, status, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`
      )
      .bind(
        diff.id,
        diff.kind,
        diff.oldFactId ?? null,
        diff.proposedFact,
        diff.proposedSpace,
        diff.proposedKeywords,
        diff.reason,
        diff.status,
        diff.createdAt,
        diff.resolvedAt ?? null
      )
      .run();
    this.recordRowsWritten(res.meta);
  }

  async listPendingDiffs(
    status?: "pending" | "approved" | "rejected",
    limit = 30
  ): Promise<PendingDiffRecord[]> {
    const res = status
      ? await this.db
          .prepare(
            "SELECT * FROM pending_diffs WHERE status = ? ORDER BY created_at DESC LIMIT ?"
          )
          .bind(status, limit)
          .all()
      : await this.db
          .prepare("SELECT * FROM pending_diffs ORDER BY created_at DESC LIMIT ?")
          .bind(limit)
          .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToDiff);
  }

  async resolvePendingDiff(
    id: string,
    status: "approved" | "rejected",
    nowIso: string
  ): Promise<PendingDiffRecord | null> {
    const existing = await this.db
      .prepare("SELECT * FROM pending_diffs WHERE id = ? LIMIT 1")
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return null;
    const res = await this.db
      .prepare("UPDATE pending_diffs SET status = ?, resolved_at = ? WHERE id = ?")
      .bind(status, nowIso, id)
      .run();
    this.recordRowsWritten(res.meta);
    return {
      ...rowToDiff(existing),
      status,
      resolvedAt: nowIso,
    };
  }

  // ===== Adaptive Personal Style Profile (Zero-Delete, Human-Only Speech Firewall) =====

  async listUserStyleEpisodes(opts: {
    sinceTs?: string;
    order?: "asc" | "desc";
    limit: number;
  }): Promise<EpisodeRecord[]> {
    // HARD SQL FIREWALL: ONLY genuine user turns from PWA / Voice channels — NEVER MCP AI-authored facts or private notes!
    const clauses: string[] = [
      "role = 'user'",
      "channel IN ('pwa', 'voice')",
      "privacy_tier = 'assistant_safe'",
      "archived = 0",
    ];
    const params: unknown[] = [];
    if (opts.sinceTs) {
      clauses.push("ts > ?");
      params.push(opts.sinceTs);
    }
    const dir = opts.order === "desc" ? "DESC" : "ASC";
    params.push(Math.max(1, Math.min(120, opts.limit)));
    const res = await this.db
      .prepare(`SELECT * FROM episodes WHERE ${clauses.join(" AND ")} ORDER BY ts ${dir} LIMIT ?`)
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToEpisode);
  }

  async getActiveStyleProfile(): Promise<StyleProfileRecord | null> {
    const row = await this.db
      .prepare(
        "SELECT * FROM style_profiles WHERE status = 'active' AND archived = 0 ORDER BY version DESC LIMIT 1"
      )
      .first<Record<string, unknown>>();
    return row ? rowToStyleProfile(row) : null;
  }

  async getStyleProfileById(id: string): Promise<StyleProfileRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM style_profiles WHERE id = ? LIMIT 1")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? rowToStyleProfile(row) : null;
  }

  async listStyleProfiles(opts?: {
    status?: StyleProfileStatus;
    limit?: number;
  }): Promise<StyleProfileRecord[]> {
    const limit = Math.max(1, Math.min(50, opts?.limit ?? 20));
    const res = opts?.status
      ? await this.db
          .prepare(
            "SELECT * FROM style_profiles WHERE status = ? AND archived = 0 ORDER BY version DESC LIMIT ?"
          )
          .bind(opts.status, limit)
          .all()
      : await this.db
          .prepare("SELECT * FROM style_profiles WHERE archived = 0 ORDER BY version DESC LIMIT ?")
          .bind(limit)
          .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToStyleProfile);
  }

  async listStyleProfilesSince(sinceIso: string, limit: number): Promise<StyleProfileRecord[]> {
    const res = await this.db
      .prepare("SELECT * FROM style_profiles WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?")
      .bind(sinceIso, limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToStyleProfile);
  }

  async getNextStyleProfileVersion(): Promise<number> {
    const row = await this.db
      .prepare("SELECT MAX(version) as max_v FROM style_profiles")
      .first<{ max_v?: number | null }>();
    return Number(row?.max_v ?? 0) + 1;
  }

  async insertStyleProfile(profile: StyleProfileRecord): Promise<{ version: number }> {
    // Atomic version calculation inside SQL prevents concurrent MAX(version)+1 UNIQUE race conditions!
    const row = await this.db
      .prepare(
        `INSERT INTO style_profiles
         (id, version, status, blueprint_json, manual_overrides_md, base_prompt,
          source_sample_count, created_by, created_at, updated_at, archived, archived_at)
         VALUES (
           ?,
           COALESCE((SELECT MAX(version) FROM style_profiles), 0) + 1,
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         )
         ON CONFLICT(id) DO NOTHING
         RETURNING version`
      )
      .bind(
        profile.id,
        profile.status,
        profile.blueprintJson,
        profile.manualOverridesMd,
        profile.basePrompt,
        profile.sourceSampleCount,
        profile.createdBy,
        profile.createdAt,
        profile.updatedAt,
        profile.archived ? 1 : 0,
        profile.archivedAt ?? null
      )
      .first<{ version?: number }>();
    this.trackedWrites += row?.version ? 1 : 0;
    return { version: Number(row?.version ?? profile.version) };
  }

  async activateStyleProfile(profileId: string, nowIso: string): Promise<StyleProfileRecord | null> {
    const target = await this.getStyleProfileById(profileId);
    if (!target) return null;
    const supersedePrev = this.db
      .prepare(
        "UPDATE style_profiles SET status = 'superseded', updated_at = ? WHERE status = 'active' AND id != ?"
      )
      .bind(nowIso, profileId);
    const activateTarget = this.db
      .prepare(
        "UPDATE style_profiles SET status = 'active', archived = 0, archived_at = NULL, updated_at = ? WHERE id = ?"
      )
      .bind(nowIso, profileId);
    // Atomically promote any draft exemplars attached to this draft profile (fixes draft exemplar leakage!)
    const promoteDraftExemplars = this.db
      .prepare(
        "UPDATE style_exemplars SET archived = 0, archived_at = NULL, draft_profile_id = NULL, updated_at = ? WHERE draft_profile_id = ?"
      )
      .bind(nowIso, profileId);
    const results = await this.db.batch([supersedePrev, activateTarget, promoteDraftExemplars]);
    for (const r of results) this.recordRowsWritten(r.meta);
    return {
      ...target,
      status: "active",
      archived: 0,
      archivedAt: null,
      updatedAt: nowIso,
    };
  }

  async updateStyleProfileStatus(
    profileId: string,
    status: StyleProfileStatus,
    nowIso: string
  ): Promise<StyleProfileRecord | null> {
    const target = await this.getStyleProfileById(profileId);
    if (!target) return null;
    const isArchived = status === "archived" ? 1 : target.archived;
    const archivedAt = status === "archived" ? nowIso : target.archivedAt ?? null;
    const res = await this.db
      .prepare(
        "UPDATE style_profiles SET status = ?, archived = ?, archived_at = ?, updated_at = ? WHERE id = ?"
      )
      .bind(status, isArchived, archivedAt, nowIso, profileId)
      .run();
    this.recordRowsWritten(res.meta);
    return {
      ...target,
      status,
      archived: isArchived,
      archivedAt,
      updatedAt: nowIso,
    };
  }

  async upsertStyleExemplar(exemplar: StyleExemplarRecord): Promise<{ inserted: boolean }> {
    const res = await this.db
      .prepare(
        `INSERT INTO style_exemplars
         (id, origin_hash, lang, source_channel, cleaned_text, generic_ai_contrast,
          ide_safe, locked_by_user, score, archived, archived_at, draft_profile_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(origin_hash) DO NOTHING`
      )
      .bind(
        exemplar.id,
        exemplar.originHash,
        exemplar.lang,
        exemplar.sourceChannel,
        exemplar.cleanedText,
        exemplar.genericAiContrast,
        exemplar.ideSafe ? 1 : 0,
        exemplar.lockedByUser ? 1 : 0,
        exemplar.score,
        exemplar.archived ? 1 : 0,
        exemplar.archivedAt ?? null,
        exemplar.draftProfileId ?? null,
        exemplar.createdAt,
        exemplar.updatedAt
      )
      .run();
    this.recordRowsWritten(res.meta);
    return { inserted: Number(res.meta?.changes ?? 0) >= 1 };
  }

  async upsertStyleExemplarBatch(
    exemplars: StyleExemplarRecord[]
  ): Promise<{ insertedCount: number }> {
    if (exemplars.length === 0) return { insertedCount: 0 };
    const stmts = exemplars.map((ex) =>
      this.db
        .prepare(
          `INSERT INTO style_exemplars
           (id, origin_hash, lang, source_channel, cleaned_text, generic_ai_contrast,
            ide_safe, locked_by_user, score, archived, archived_at, draft_profile_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(origin_hash) DO NOTHING`
        )
        .bind(
          ex.id,
          ex.originHash,
          ex.lang,
          ex.sourceChannel,
          ex.cleanedText,
          ex.genericAiContrast,
          ex.ideSafe ? 1 : 0,
          ex.lockedByUser ? 1 : 0,
          ex.score,
          ex.archived ? 1 : 0,
          ex.archivedAt ?? null,
          ex.draftProfileId ?? null,
          ex.createdAt,
          ex.updatedAt
        )
    );
    const results = await this.db.batch(stmts);
    let insertedCount = 0;
    for (const r of results) {
      this.recordRowsWritten(r.meta);
      if (Number(r.meta?.changes ?? 0) >= 1) insertedCount++;
    }
    return { insertedCount };
  }

  async pruneExcessStyleExemplars(
    lang: StyleLang,
    maxActive: number,
    nowIso: string
  ): Promise<number> {
    // Enforce MAX_EXEMPLARS_PER_LANG via Zero-Delete auto-archive of lowest-scoring unlocked exemplars
    const res = await this.db
      .prepare(
        `UPDATE style_exemplars
         SET archived = 1, archived_at = ?, updated_at = ?
         WHERE id IN (
           SELECT id FROM style_exemplars
           WHERE archived = 0 AND lang = ? AND locked_by_user = 0
           ORDER BY score DESC, updated_at DESC
           LIMIT -1 OFFSET ?
         )`
      )
      .bind(nowIso, nowIso, lang, Math.max(1, maxActive))
      .run();
    this.recordRowsWritten(res.meta);
    return Number(res.meta?.changes ?? 0);
  }

  async listStyleExemplars(opts?: {
    lang?: StyleLang;
    ideSafeOnly?: boolean;
    includeArchived?: boolean;
    limit?: number;
  }): Promise<StyleExemplarRecord[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (!opts?.includeArchived) {
      clauses.push("archived = 0");
    }
    if (opts?.lang) {
      clauses.push("lang = ?");
      params.push(opts.lang);
    }
    if (opts?.ideSafeOnly) {
      clauses.push("ide_safe = 1");
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    params.push(Math.max(1, Math.min(80, opts?.limit ?? 20)));
    const res = await this.db
      .prepare(
        `SELECT * FROM style_exemplars ${where} ORDER BY locked_by_user DESC, score DESC, updated_at DESC LIMIT ?`
      )
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToStyleExemplar);
  }

  async listStyleExemplarsSince(sinceIso: string, limit: number): Promise<StyleExemplarRecord[]> {
    const res = await this.db
      .prepare("SELECT * FROM style_exemplars WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?")
      .bind(sinceIso, limit)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToStyleExemplar);
  }

  async updateStyleExemplarFlags(
    exemplarId: string,
    fields: {
      ideSafe?: boolean;
      lockedByUser?: boolean;
      archived?: boolean;
      cleanedText?: string;
      genericAiContrast?: string;
    },
    nowIso: string
  ): Promise<StyleExemplarRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM style_exemplars WHERE id = ? LIMIT 1")
      .bind(exemplarId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    const cur = rowToStyleExemplar(row);
    const nextIdeSafe = fields.ideSafe !== undefined ? (fields.ideSafe ? 1 : 0) : cur.ideSafe;
    const nextLocked =
      fields.lockedByUser !== undefined ? (fields.lockedByUser ? 1 : 0) : cur.lockedByUser;
    const nextArchived = fields.archived !== undefined ? (fields.archived ? 1 : 0) : cur.archived;
    const nextArchivedAt =
      fields.archived !== undefined ? (fields.archived ? nowIso : null) : (cur.archivedAt ?? null);
    const nextCleaned = fields.cleanedText !== undefined ? fields.cleanedText : cur.cleanedText;
    const nextContrast =
      fields.genericAiContrast !== undefined ? fields.genericAiContrast : cur.genericAiContrast;

    const res = await this.db
      .prepare(
        `UPDATE style_exemplars
         SET ide_safe = ?, locked_by_user = ?, archived = ?, archived_at = ?,
             cleaned_text = ?, generic_ai_contrast = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        nextIdeSafe,
        nextLocked,
        nextArchived,
        nextArchivedAt,
        nextCleaned,
        nextContrast,
        nowIso,
        exemplarId
      )
      .run();
    this.recordRowsWritten(res.meta);
    return {
      ...cur,
      ideSafe: nextIdeSafe,
      lockedByUser: nextLocked,
      archived: nextArchived,
      archivedAt: nextArchivedAt,
      cleanedText: nextCleaned,
      genericAiContrast: nextContrast,
      updatedAt: nowIso,
    };
  }

  async insertStyleIntakeBatch(items: StyleIntakeRecord[]): Promise<{ insertedCount: number }> {
    if (items.length === 0) return { insertedCount: 0 };
    const stmts = items.map((item) =>
      this.db
        .prepare(
          `INSERT INTO style_intake
           (id, content_hash, harness, workspace, lang, text, consumed, archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(content_hash) DO NOTHING`
        )
        .bind(
          item.id,
          item.contentHash,
          item.harness,
          item.workspace,
          item.lang,
          item.text,
          item.consumed ? 1 : 0,
          item.archived ? 1 : 0,
          item.createdAt,
          item.updatedAt
        )
    );
    const results = await this.db.batch(stmts);
    let insertedCount = 0;
    for (const r of results) {
      this.recordRowsWritten(r.meta);
      if (Number(r.meta?.changes ?? 0) >= 1) insertedCount++;
    }
    return { insertedCount };
  }

  async listPendingStyleIntake(limit: number): Promise<StyleIntakeRecord[]> {
    const res = await this.db
      .prepare(
        "SELECT * FROM style_intake WHERE consumed = 0 AND archived = 0 ORDER BY created_at ASC LIMIT ?"
      )
      .bind(Math.max(1, Math.min(60, limit)))
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToStyleIntake);
  }

  async markStyleIntakeConsumed(ids: string[], nowIso: string): Promise<void> {
    if (ids.length === 0) return;
    // Single SQL statement instead of N individual UPDATEs (protects CF Free 50-query Cron budget!)
    const placeholders = ids.map(() => "?").join(", ");
    const res = await this.db
      .prepare(
        `UPDATE style_intake SET consumed = 1, updated_at = ? WHERE id IN (${placeholders})`
      )
      .bind(nowIso, ...ids)
      .run();
    this.recordRowsWritten(res.meta);
  }
}
