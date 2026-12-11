/**
 * Cloudflare D1 SQLite Adapter implementing MemoryStore (Port 1)
 * - Uses atomic `INSERT ... ON CONFLICT DO NOTHING` + `meta.changes === 1`
 * - Minimal writes, safe FTS5 sanitization, D1 daily rows_written tracking
 */

import type {
  ConversationRecord,
  EpisodeRecord,
  FactRecord,
  MemoryStore,
  PendingDiffRecord,
  ProfileAnchor,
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

  async listConversations(limit = 50): Promise<ConversationRecord[]> {
    const res = await this.db
      .prepare("SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ?")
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
    episodeId: string
  ): Promise<{ deletedCount: number }> {
    const target = await this.db
      .prepare("SELECT rowid FROM episodes WHERE id = ? AND conversation_id = ? LIMIT 1")
      .bind(episodeId, conversationId)
      .first<{ rowid: number }>();
    if (!target || typeof target.rowid !== "number") return { deletedCount: 0 };

    // SQLite rowid is strictly monotonic by insertion order -> immune to clock skew!
    const res = await this.db
      .prepare("DELETE FROM episodes WHERE conversation_id = ? AND rowid >= ?")
      .bind(conversationId, target.rowid)
      .run();
    this.recordRowsWritten(res.meta);
    return { deletedCount: Number(res.meta?.changes ?? 0) };
  }

  async deleteConversation(id: string): Promise<boolean> {
    // Keep extracted lifelong facts intact; remove thread listing and detach episodes cleanly
    const [delConv] = await this.db.batch([
      this.db.prepare("DELETE FROM conversations WHERE id = ?").bind(id),
      this.db
        .prepare("UPDATE episodes SET conversation_id = NULL WHERE conversation_id = ?")
        .bind(id),
    ]);
    this.recordRowsWritten(delConv.meta);
    return Number(delConv.meta?.changes ?? 0) >= 1;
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
        "SELECT * FROM episodes WHERE conversation_id = ? ORDER BY ts ASC LIMIT ?"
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
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (space) {
      clauses.push("space = ?");
      params.push(space);
    }
    if (!includePrivate) {
      clauses.push("privacy_tier = 'assistant_safe'");
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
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
        "SELECT * FROM episodes WHERE consolidated = 0 AND privacy_tier = 'assistant_safe' ORDER BY ts ASC LIMIT ?"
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
          valid_from, valid_to, recorded_at, superseded_by, active, version,
          schema_version, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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

  async listActiveFacts(opts?: {
    space?: string;
    includePrivate?: boolean;
    limit?: number;
  }): Promise<FactRecord[]> {
    const clauses: string[] = ["active = 1"];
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
        `SELECT * FROM facts WHERE ${clauses.join(" AND ")} ORDER BY importance DESC, updated_at DESC LIMIT ?`
      )
      .bind(...params)
      .all();
    return ((res.results ?? []) as Record<string, unknown>[]).map(rowToFact);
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

    const clauses: string[] = ["facts_fts MATCH ?", "f.active = 1"];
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
          valid_from, valid_to, recorded_at, superseded_by, active, version,
          schema_version, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        newFact.version,
        newFact.schemaVersion,
        newFact.metadataJson ?? null,
        newFact.updatedAt
      );

    // Note: Does NOT update fact_norm or keywords_bi -> triggers ZERO FTS5 re-index writes!
    const updateOldStmt = this.db
      .prepare(
        `UPDATE facts
         SET active = 0, valid_to = ?, superseded_by = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND active = 1`
      )
      .bind(nowIso, newFact.id, nowIso, oldFactId);

    const [insRes, updRes] = await this.db.batch([insertStmt, updateOldStmt]);
    this.recordRowsWritten(insRes.meta);
    this.recordRowsWritten(updRes.meta);
    return { superseded: Number(updRes.meta?.changes ?? 0) >= 1 };
  }

  async deactivateFact(factId: string, nowIso: string): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE facts
         SET active = 0, valid_to = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND active = 1`
      )
      .bind(nowIso, nowIso, factId)
      .run();
    this.recordRowsWritten(res.meta);
    return Number(res.meta?.changes ?? 0) >= 1;
  }

  async listSpaces(): Promise<Array<{ space: string; count: number }>> {
    const res = await this.db
      .prepare(
        "SELECT space, COUNT(*) as cnt FROM facts WHERE active = 1 GROUP BY space ORDER BY cnt DESC"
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
}
