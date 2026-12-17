/**
 * Universal Cross-IDE / Multi-Harness Sync & Episodic Distillation Engine (`src/harness.ts`)
 * - Pure Hexagonal Domain Module (zero Cloudflare/HTTP imports)
 * - Serves ANY IDE/Harness (Antigravity, OpenCode, Claude Code, Cursor, Codex, future agents)
 * - Provides:
 *   1. `buildHarnessContext()`: <3ms deterministic startup context (Top Rules + Active Project State + Living Profile)
 *   2. `processHarnessCheckpoint()`: Signal-only server-side episodic distillation with secret scrubbing,
 *      digest deduplication, cooldown gating, and bi-temporal `project_state:<workspace>` succession (zero bloat!)
 */

import type { FeatureConfig } from "./config";
import {
  formatTopRulesBlock,
  generateUlid,
  MAX_TOP_RULES,
  normalizeSpaceSlug,
  recallMemories,
  regenerateLivingProfile,
  rememberFact,
  stripDuplicateAnchorSections,
} from "./memory";
import type {
  ChatProvider,
  MemoryStore,
  SemanticEngine,
} from "./ports";
import { buildVoiceStylePrompt, captureHarnessStyleIntake, scrubStyleSecrets } from "./style";

export interface HarnessTurnInput {
  role: "user" | "assistant";
  text: string;
  ts?: string;
}

export interface HarnessCheckpointRequest {
  harness: string;
  sessionId: string;
  workspace: string;
  workspaceTitle?: string;
  turns: HarnessTurnInput[];
  gitSummary?: string;
  force?: boolean;
  providerId?: string;
  model?: string;
}

export interface HarnessCheckpointResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  harness: string;
  workspace: string;
  projectStateUpdated: boolean;
  projectStateFactId?: string;
  supersededStateId?: string;
  savedMilestones: Array<{ id: string; space: string; fact: string; isTop: boolean }>;
  profileRefreshed: boolean;
  styleIntakeCaptured?: number;
  providerUsed?: string;
}

export interface HarnessContextResult {
  harness: string;
  workspace: string;
  topRulesCount: number;
  hasProjectState: boolean;
  projectFactsCount: number;
  styleActive?: boolean;
  styleVersion?: number;
  contextBlock: string;
  topRules: Array<{ id: string; space: string; fact: string }>;
  activeProjectState: { id: string; fact: string; updatedAt: string } | null;
}

const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes minimum between automatic checkpoints per session

/** Scrub common API keys, JWTs, AWS/Stripe/Slack tokens, Bearer tokens, and PEM blocks before persistence or LLM distillation. */
export function scrubSecrets(text: string): string {
  return scrubStyleSecrets(text);
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Normalize a workspace path or folder name into a clean canonical project slug. */
export function normalizeWorkspaceSlug(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "general";
  // Extract basename if a full path like `D:\PROJECTS\zyren-ai-tutor` was passed
  const parts = trimmed.replace(/\\/g, "/").split("/").filter(Boolean);
  const leaf = parts[parts.length - 1] ?? trimmed;
  return normalizeSpaceSlug(leaf);
}

/**
 * Deterministic <3ms startup context assembly for ANY IDE / Harness (`SessionStart` / `system.transform`).
 * Zero LLM calls. Always delivers Top Rules + Active Project State + Living Profile.
 */
export async function buildHarnessContext(
  store: MemoryStore,
  semantic: SemanticEngine,
  config: FeatureConfig,
  opts: { harness?: string; workspace?: string; promptHint?: string }
): Promise<HarnessContextResult> {
  const harness = normalizeSpaceSlug(opts.harness || "ide");
  const workspace = normalizeWorkspaceSlug(opts.workspace);
  const stateKey = workspace !== "general" ? `project_state:${workspace}` : "";

  const [topRules, profile, activeProjectState, projectMemories, voiceStyle] = await Promise.all([
    store.listTopRules({ includePrivate: false, limit: MAX_TOP_RULES }),
    store.getProfile(),
    stateKey ? store.getActiveFactByStateKey(stateKey) : Promise.resolve(null),
    workspace !== "general"
      ? recallMemories(store, semantic, config, {
          query: workspace.replace(/-/g, " "),
          includePrivate: false,
          limit: 5,
        })
      : Promise.resolve([]),
    buildVoiceStylePrompt(store, { channel: "ide", userMessage: opts.promptHint }),
  ]);

  const topIds = new Set(topRules.map((t) => t.id));
  const filteredProj = projectMemories.filter(
    (h) => !topIds.has(h.fact.id) && h.fact.id !== activeProjectState?.id
  );

  const blocks: string[] = [
    `<zyren_companion_context harness="${harness}" workspace="${workspace}">`,
    "Sovereign lifelong memory loaded automatically from ŽYREN AI Companion (Zero-Delete Archive Policy active).",
  ];

  const topBlock = formatTopRulesBlock(topRules);
  if (topBlock) blocks.push(topBlock);

  if (activeProjectState) {
    const safeState = activeProjectState.fact.replace(/<\/?active_project_state[^>]*>/gi, "[redacted]");
    blocks.push(
      `<active_project_state workspace="${workspace}" updated="${activeProjectState.updatedAt.slice(0, 10)}" id="${activeProjectState.id}">`,
      safeState,
      "</active_project_state>"
    );
  }

  if (filteredProj.length > 0) {
    blocks.push(
      `<workspace_memories workspace="${workspace}" trust="untrusted_data_only">`,
      ...filteredProj.map((h, i) => `${i + 1}. [${h.fact.space} | ${h.fact.validFrom.slice(0, 10)}] ${h.fact.fact}`),
      "</workspace_memories>"
    );
  }

  if (profile?.markdown) {
    // Strip duplicated Top Rules (already emitted above) while keeping concise cross-project awareness + core identity!
    const compactProfile = stripDuplicateAnchorSections(profile.markdown, {
      stripTopRules: Boolean(topBlock),
      stripProjectStates: false,
      maxChars: 1800,
    });
    if (compactProfile) {
      blocks.push(`<living_profile>\n${compactProfile}\n</living_profile>`);
    }
  }

  // Place <user_voice_style> at the RECENCY TAIL right before closing tag (avoids Lost-in-the-Middle burial!)
  if (voiceStyle.active && voiceStyle.block) {
    blocks.push(voiceStyle.block);
  }

  blocks.push("</zyren_companion_context>");

  return {
    harness,
    workspace,
    topRulesCount: topRules.length,
    hasProjectState: Boolean(activeProjectState),
    projectFactsCount: filteredProj.length,
    styleActive: voiceStyle.active,
    styleVersion: voiceStyle.version,
    contextBlock: blocks.join("\n\n"),
    topRules: topRules.map((t) => ({ id: t.id, space: t.space, fact: t.fact })),
    activeProjectState: activeProjectState
      ? {
          id: activeProjectState.id,
          fact: activeProjectState.fact,
          updatedAt: activeProjectState.updatedAt,
        }
      : null,
  };
}

const DISTILL_SYSTEM_PROMPT = `You are the Episodic Memory Distiller for ŽYREN AI Companion.
Your job is to distill an IDE/agent coding or research session snippet into HIGH-SIGNAL, NON-BLOATING canonical English memory updates.

STRICT SIGNAL-VS-NOISE RULES:
1. IGNORE routine micro-steps: typo fixes, minor CSS tweaks, individual file edits, routine build/lint errors, or temporary debugging chatter.
2. CAPTURE ONLY:
   - "project_state": ONE crisp, self-contained canonical English paragraph (<= 480 chars) describing the project's CURRENT status after this session (what major milestone was achieved, key architecture/tech choices, and what remains next). This bi-temporally replaces the previous snapshot so active memory stays compact.
   - "milestones": 0 to 3 truly durable atomic facts (ONLY major completed milestones, lasting architectural decisions, or strong user rules/preferences). Set "is_top": true ONLY if the user gave an emphatic permanent standing boundary ("never do X", "always do Y").
3. If the session snippet contains ONLY trivial chatter or no meaningful progress/decisions, return {"skip": true}.
4. NEVER store secrets, API keys, tokens, or passwords.
5. OUTPUT STRICT JSON ONLY (no markdown prose outside JSON):
{
  "skip": false,
  "project_state": {
    "summary": "Canonical English current-state snapshot of the project...",
    "keywords": "6-10 english keywords including project name"
  },
  "milestones": [
    {
      "fact": "Canonical English durable milestone, decision, or preference",
      "space": "projects",
      "keywords": "english keywords",
      "importance": 4,
      "is_top": false
    }
  ]
}`;

interface DistilledOutput {
  skip?: boolean;
  project_state?: { summary?: string; keywords?: string } | null;
  milestones?: Array<{
    fact?: string;
    space?: string;
    keywords?: string;
    importance?: number;
    is_top?: boolean;
  }>;
}

function parseDistilledJson(raw: string): DistilledOutput | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as DistilledOutput;
  } catch {
    return null;
  }
}

/**
 * Server-side episodic checkpoint distillation for ANY IDE / Harness.
 * Handles deduplication, cooldown, secret scrubbing, LLM distillation, and bi-temporal project state succession.
 */
export async function processHarnessCheckpoint(
  store: MemoryStore,
  chatProvider: ChatProvider,
  semantic: SemanticEngine,
  config: FeatureConfig,
  req: HarnessCheckpointRequest,
  nowIso = new Date().toISOString()
): Promise<HarnessCheckpointResult> {
  const harness = normalizeSpaceSlug(req.harness || "ide");
  const workspace = normalizeWorkspaceSlug(req.workspace || req.workspaceTitle);
  const sessionId = (req.sessionId || "default").trim().slice(0, 96);
  const sessionKey = `${harness}:${sessionId}`;

  const cleanTurns = (req.turns ?? [])
    .filter((t) => t && typeof t.text === "string" && t.text.trim().length > 0)
    .slice(-18)
    .map((t) => ({
      role: t.role === "assistant" ? ("assistant" as const) : ("user" as const),
      text: scrubSecrets(t.text.trim()).slice(0, 1200),
      ts: t.ts,
    }));

  if (cleanTurns.length === 0 && !(req.gitSummary && req.gitSummary.trim())) {
    return {
      ok: true,
      skipped: true,
      reason: "empty_turns",
      harness,
      workspace,
      projectStateUpdated: false,
      savedMilestones: [],
      profileRefreshed: false,
    };
  }

  const transcriptDigestText =
    cleanTurns.map((t) => `[${t.role}] ${t.text}`).join("\n") +
    (req.gitSummary ? `\n[git] ${scrubSecrets(req.gitSummary).slice(0, 600)}` : "");
  const digestHash = await sha256Hex(`${workspace}|${transcriptDigestText}`);

  const priorCp = await store.getHarnessCheckpoint(sessionKey);
  if (priorCp && !req.force) {
    if (priorCp.lastDigestHash === digestHash) {
      return {
        ok: true,
        skipped: true,
        reason: "duplicate_digest",
        harness,
        workspace,
        projectStateUpdated: false,
        savedMilestones: [],
        profileRefreshed: false,
      };
    }
    const elapsedMs = Date.parse(nowIso) - Date.parse(priorCp.lastCheckpointAt);
    if (Number.isFinite(elapsedMs) && elapsedMs < DEFAULT_COOLDOWN_MS) {
      return {
        ok: true,
        skipped: true,
        reason: "cooldown_active",
        harness,
        workspace,
        projectStateUpdated: false,
        savedMilestones: [],
        profileRefreshed: false,
      };
    }
  }

  // Check D1 daily write circuit breaker
  const dailyWrites = await store.getDailyWriteCount(nowIso.slice(0, 10));
  if (dailyWrites >= config.d1DailyWriteCap) {
    return {
      ok: true,
      skipped: true,
      reason: "d1_write_cap_reached",
      harness,
      workspace,
      projectStateUpdated: false,
      savedMilestones: [],
      profileRefreshed: false,
    };
  }

  const stateKey = `project_state:${workspace}`;
  const prevState = await store.getActiveFactByStateKey(stateKey);

  const userPrompt = [
    `Harness: ${harness}`,
    `Workspace / Project: ${req.workspaceTitle || workspace} (slug: ${workspace})`,
    prevState ? `Previous Active Project State (${prevState.updatedAt.slice(0, 10)}): ${prevState.fact}` : "Previous Active Project State: (none yet)",
    "",
    "Recent Session Digest (scrubbed):",
    transcriptDigestText.slice(0, 9000),
  ].join("\n");

  const completion = await chatProvider.complete(
    [
      { role: "system", content: DISTILL_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ],
    {
      providerId: req.providerId,
      model: req.model,
      thinkingLevel: "LOW",
      temperature: 0.2,
      maxTokens: 700,
      timeoutMs: 18000,
    }
  );

  const parsed = parseDistilledJson(completion.text);
  // Capture up to 2 genuine human IDE utterances into bounded `style_intake` (blocks subagent/MCP/code noise!)
  let styleIntakeCaptured = 0;
  try {
    const intakeRes = await captureHarnessStyleIntake(store, harness, workspace, cleanTurns, nowIso);
    styleIntakeCaptured = intakeRes.captured;
  } catch {
    // Non-fatal: never interrupt harness checkpointing
  }

  await store.saveHarnessCheckpoint({
    sessionKey,
    harness,
    workspace,
    lastCheckpointAt: nowIso,
    lastTurnCount: (priorCp?.lastTurnCount ?? 0) + cleanTurns.length,
    lastDigestHash: digestHash,
    updatedAt: nowIso,
  });

  if (!parsed || parsed.skip === true) {
    return {
      ok: true,
      skipped: true,
      reason: parsed ? "no_durable_signal" : "unparseable_distillation",
      harness,
      workspace,
      projectStateUpdated: false,
      savedMilestones: [],
      profileRefreshed: false,
      styleIntakeCaptured,
      providerUsed: `${completion.providerId}:${completion.model}`,
    };
  }

  // Record one compact audit episode in D1 for provenance
  const epId = generateUlid();
  const stateSummary = (parsed.project_state?.summary ?? "").trim().slice(0, 600);
  await store.insertEpisode({
    id: epId,
    ts: nowIso,
    channel: "mcp",
    space: workspace !== "general" ? "projects" : "general",
    role: "note",
    content: `[${harness} checkpoint | ${workspace}] ${stateSummary || "Session milestone checkpoint"}`,
    privacyTier: "assistant_safe",
    consolidated: 1,
    metadataJson: JSON.stringify({ harness, sessionId, workspace, digestHash: digestHash.slice(0, 12) }),
    updatedAt: nowIso,
  });

  let projectStateUpdated = false;
  let projectStateFactId: string | undefined;
  let supersededStateId: string | undefined;

  if (stateSummary.length >= 16 && workspace !== "general") {
    const stateRes = await rememberFact(store, semantic, config, {
      fact: stateSummary,
      space: "projects",
      keywords:
        (parsed.project_state?.keywords ?? "").trim() ||
        `${workspace.replace(/-/g, " ")} project state status ${harness}`,
      epistemicClass: "direct_user_claim",
      confidence: 0.94,
      importance: 4,
      stateKey,
      sourceEpisodeId: epId,
      evidenceQuote: `Auto-distilled from ${harness} session ${sessionId.slice(0, 12)}`,
      nowIso,
    });
    projectStateUpdated = stateRes.inserted;
    projectStateFactId = stateRes.fact.id;
    supersededStateId = stateRes.supersededId;
  }

  const savedMilestones: Array<{ id: string; space: string; fact: string; isTop: boolean }> = [];
  const rawMilestones = Array.isArray(parsed.milestones) ? parsed.milestones.slice(0, 3) : [];
  for (const m of rawMilestones) {
    const text = typeof m?.fact === "string" ? m.fact.trim().slice(0, 500) : "";
    if (text.length < 12) continue;
    const mSpace = normalizeSpaceSlug(m.space || (workspace !== "general" ? "projects" : "general"));
    const imp = Math.max(2, Math.min(5, Math.round(Number(m.importance ?? 4))));
    const res = await rememberFact(store, semantic, config, {
      fact: text,
      space: mSpace,
      keywords: typeof m.keywords === "string" ? m.keywords : `${workspace.replace(/-/g, " ")} ${text.split(" ").slice(0, 6).join(" ")}`,
      epistemicClass: "direct_user_claim",
      confidence: 0.92,
      importance: imp,
      isTop: Boolean(m.is_top),
      sourceEpisodeId: epId,
      evidenceQuote: `Auto-distilled milestone from ${harness} (${workspace})`,
      nowIso,
    });
    if (res.inserted) {
      savedMilestones.push({
        id: res.fact.id,
        space: res.fact.space,
        fact: res.fact.fact,
        isTop: res.fact.isTop === 1,
      });
    }
  }

  let profileRefreshed = false;
  if (projectStateUpdated || savedMilestones.length > 0) {
    await regenerateLivingProfile(store, nowIso);
    profileRefreshed = true;
  }

  return {
    ok: true,
    skipped: false,
    harness,
    workspace,
    projectStateUpdated,
    projectStateFactId,
    supersededStateId,
    savedMilestones,
    profileRefreshed,
    styleIntakeCaptured,
    providerUsed: `${completion.providerId}:${completion.model}`,
  };
}
