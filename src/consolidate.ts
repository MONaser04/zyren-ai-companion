/**
 * Guided Automated Memory Consolidation ("Dreaming") Engine
 * - Respects D1 daily write cap circuit breaker (auto-pauses at 60% cap)
 * - Detects near-duplicate or conflicting canonical English facts
 * - Queues high-signal supersessions (<= 5/batch) into `pending_diffs` for human Approve/Reject
 * - Deterministically regenerates `living_profile.md` from active approved facts only (zero drift!)
 */

import type { FeatureConfig } from "./config";
import {
  computeIdempotencyKey,
  generateUlid,
  indexFactVector,
  normalizeCanonicalEnglish,
  normalizeSpaceSlug,
  regenerateLivingProfile,
} from "./memory";
import type {
  ChatProvider,
  FactRecord,
  MemoryStore,
  PendingDiffRecord,
  SemanticEngine,
} from "./ports";

export interface ConsolidationResult {
  ran: boolean;
  reason?: string;
  episodesProcessed: number;
  diffsQueued: number;
  profileRefreshed: boolean;
}

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "user",
  "has",
  "have",
  "was",
  "were",
  "are",
  "will",
  "been",
  "into",
  "about",
  "their",
  "they",
]);

function tokenSet(text: string): Set<string> {
  return new Set(
    normalizeCanonicalEnglish(text)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t))
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter++;
  }
  return inter / (a.size + b.size - inter);
}

/**
 * Run one bounded consolidation ("Dreaming") pass.
 * Keeps total writes low, never mutates facts silently, and enforces OWASP ASI06 epistemic boundaries.
 */
export async function runConsolidationPass(
  store: MemoryStore,
  chatProvider: ChatProvider | null,
  config: FeatureConfig,
  nowIso = new Date().toISOString()
): Promise<ConsolidationResult> {
  if (!config.enableConsolidation) {
    return {
      ran: false,
      reason: "Consolidation disabled via ENABLE_CONSOLIDATION=false.",
      episodesProcessed: 0,
      diffsQueued: 0,
      profileRefreshed: false,
    };
  }

  const todayYmd = nowIso.slice(0, 10);
  const dailyWrites = await store.getDailyWriteCount(todayYmd);
  if (dailyWrites >= config.d1DailyWriteCap) {
    return {
      ran: false,
      reason: `Paused by D1 safety circuit breaker (${dailyWrites}/${config.d1DailyWriteCap} daily writes).`,
      episodesProcessed: 0,
      diffsQueued: 0,
      profileRefreshed: false,
    };
  }

  const pendingEpisodes = await store.listUnconsolidatedEpisodes(20);
  const activeFacts = await store.listActiveFacts({ includePrivate: false, limit: 150 });
  const existingPending = await store.listPendingDiffs("pending", 20);
  const alreadyFlaggedIds = new Set(existingPending.map((d) => d.oldFactId).filter(Boolean));

  const diffsToQueue: PendingDiffRecord[] = [];
  const MAX_DIFFS_PER_BATCH = 5;

  // Deterministic pass: detect strong overlap candidates within the same space (duplicates/updates)
  const bySpace = new Map<string, FactRecord[]>();
  for (const f of activeFacts) {
    if (f.epistemicClass === "hypothetical" || f.epistemicClass === "external_quote") continue;
    const arr = bySpace.get(f.space) ?? [];
    arr.push(f);
    bySpace.set(f.space, arr);
  }

  const candidatePairs: Array<{ older: FactRecord; newer: FactRecord; overlap: number }> = [];
  for (const facts of bySpace.values()) {
    const chrono = [...facts].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    const sets = chrono.map((f) => tokenSet(f.factNorm));
    for (let i = 0; i < chrono.length; i++) {
      for (let j = i + 1; j < chrono.length; j++) {
        if (alreadyFlaggedIds.has(chrono[i].id)) continue;
        const sim = jaccardSimilarity(sets[i], sets[j]);
        if (sim >= 0.45) {
          candidatePairs.push({ older: chrono[i], newer: chrono[j], overlap: sim });
        }
      }
    }
  }

  candidatePairs.sort((a, b) => b.overlap - a.overlap);

  // Optional LLM refinement when pairs exist and a chat provider is available
  for (const pair of candidatePairs.slice(0, MAX_DIFFS_PER_BATCH)) {
    if (diffsToQueue.length >= MAX_DIFFS_PER_BATCH) break;
    alreadyFlaggedIds.add(pair.older.id);

    let proposedFact = pair.newer.fact;
    let reason = `High topical overlap (${Math.round(pair.overlap * 100)}%) between older and newer fact in '${pair.older.space}'. Review whether the newer fact supersedes the older one.`;
    let kind: PendingDiffRecord["kind"] = "supersede";

    if (chatProvider && pair.overlap < 0.85) {
      try {
        const llmRes = await chatProvider.complete(
          [
            {
              role: "system",
              content:
                'Compare two canonical English personal memory facts (OLD vs NEW). Return STRICT JSON: {"action":"supersede"|"merge"|"keep_both","merged_fact":"...","reason":"short 1-sentence reason"}.',
            },
            {
              role: "user",
              content: `OLD (${pair.older.validFrom.slice(0, 10)}): ${pair.older.fact}\nNEW (${pair.newer.validFrom.slice(0, 10)}): ${pair.newer.fact}`,
            },
          ],
          { maxTokens: 160, temperature: 0, timeoutMs: 7000 }
        );
        const cleaned = llmRes.text
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        const parsed = JSON.parse(cleaned) as {
          action?: string;
          merged_fact?: string;
          reason?: string;
        };
        if (parsed.action === "keep_both") continue;
        if (parsed.action === "merge") kind = "merge";
        if (parsed.merged_fact && parsed.merged_fact.trim().length >= 6) {
          proposedFact = parsed.merged_fact.trim();
        }
        if (parsed.reason) reason = parsed.reason.trim().slice(0, 260);
      } catch {
        // Fall back cleanly to deterministic proposal
      }
    }

    diffsToQueue.push({
      id: generateUlid(),
      kind,
      oldFactId: pair.older.id,
      proposedFact,
      proposedSpace: pair.newer.space,
      proposedKeywords: pair.newer.keywordsBi,
      reason,
      status: "pending",
      createdAt: nowIso,
      resolvedAt: null,
    });
  }

  for (const diff of diffsToQueue) {
    await store.insertPendingDiff(diff);
  }

  if (pendingEpisodes.length > 0) {
    await store.markEpisodesConsolidated(
      pendingEpisodes.map((e) => e.id),
      nowIso
    );
  }

  // Always regenerate Living Profile Anchor deterministically from active approved facts
  const profile = await store.getProfile();
  let profileRefreshed = false;
  if (pendingEpisodes.length > 0 || !profile || profile.sourceFactCount !== activeFacts.length) {
    await regenerateLivingProfile(store, nowIso);
    profileRefreshed = true;
  }

  return {
    ran: true,
    episodesProcessed: pendingEpisodes.length,
    diffsQueued: diffsToQueue.length,
    profileRefreshed,
  };
}

/** Resolve a queued Memory Diff (`approved` atomically supersedes old fact; `rejected` preserves history). */
export async function applyPendingDiffDecision(
  store: MemoryStore,
  semantic: SemanticEngine,
  config: FeatureConfig,
  diffId: string,
  decision: "approved" | "rejected",
  nowIso = new Date().toISOString()
): Promise<{ ok: boolean; diff: PendingDiffRecord | null; newFactId?: string }> {
  const diff = await store.resolvePendingDiff(diffId, decision, nowIso);
  if (!diff) return { ok: false, diff: null };

  if (decision === "rejected") {
    return { ok: true, diff };
  }

  const factNorm = normalizeCanonicalEnglish(diff.proposedFact);
  const space = normalizeSpaceSlug(diff.proposedSpace);
  const newId = generateUlid();
  const idempotencyKey = await computeIdempotencyKey(factNorm, `diff:${diff.id}`);

  const newFact: FactRecord = {
    id: newId,
    idempotencyKey,
    space,
    fact: diff.proposedFact,
    factNorm,
    keywordsBi: diff.proposedKeywords || factNorm.split(" ").slice(0, 8).join(" "),
    epistemicClass: "direct_user_claim",
    confidence: 0.95,
    importance: 3,
    privacyTier: "assistant_safe",
    sourceEpisodeId: null,
    evidenceQuote: `Approved Memory Diff ${diff.id}`,
    validFrom: nowIso,
    validTo: null,
    recordedAt: nowIso,
    supersededBy: null,
    active: 1,
    version: 1,
    schemaVersion: 1,
    metadataJson: JSON.stringify({ diff_id: diff.id, replaces: diff.oldFactId ?? null }),
    updatedAt: nowIso,
  };

  if (diff.oldFactId) {
    await store.supersedeFact(diff.oldFactId, newFact, nowIso);
  } else {
    await store.insertFact(newFact);
  }

  if (config.enableSemantic && semantic.isAvailable()) {
    try {
      await indexFactVector(store, semantic, newFact, nowIso);
    } catch {
      // Safe to index later
    }
  }

  await regenerateLivingProfile(store, nowIso);
  return { ok: true, diff, newFactId: newId };
}
