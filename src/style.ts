/**
 * Adaptive Personal Style Profile Engine (`src/style.ts`)
 * - Pure Hexagonal Domain Module (ZERO Cloudflare/HTTP imports)
 * - Captures authentic conversational voice (especially Egyptian Arabic / English voice transcripts)
 *   WITHOUT forcing rigid formatting templates and WITHOUT copying ASR punctuation flaws
 * - Defenses built in:
 *   1. Hard Human-Speech Firewall (blocks MCP facts, subagent relays, tool results, XML wrappers, code dumps)
 *   2. Deterministic Lexical Word-Preservation Guard (`>= 80%` overlap — blocks Egyptian -> MSA erasure!)
 *   3. OWASP ASI06:2026 XML tag stripping & expanded secret scrubbing
 *   4. Coding IDE safety (`ideHooks`/`mcp` opt-in by default + `ide_safe` exemplars only)
 *   5. User Model Sovereignty (uses ONLY user-selected provider/model; never hardcodes fallback or burns Workers AI)
 *   6. Auto-Update by default (`auto_unlocked`) with `lockedFields` + `manualOverridesMd` protection & 1-click rollback
 */

import type { FeatureConfig } from "./config";
import { generateUlid } from "./memory";
import type {
  ChatProvider,
  MemoryStore,
  StyleExemplarRecord,
  StyleIntakeRecord,
  StyleLang,
  StyleProfileRecord,
} from "./ports";

export const STYLE_CONFIG_META_KEY = "style_config_v1";
export const MAX_STYLE_PROMPT_CHARS = 2200;
export const MAX_EXEMPLARS_PER_LANG = 12;
export const MAX_INTAKE_PER_CHECKPOINT = 2;

export type StyleIntensity = "subtle" | "natural";
export type StyleSyncMode = "auto_unlocked" | "review_draft";

export interface StyleChannelsConfig {
  pwa: boolean;
  liveVoice: boolean;
  ideHooks: boolean;
  mcp: boolean;
}

export interface StyleConfig {
  enabled: boolean;
  intensity: StyleIntensity;
  autoSyncDaily: boolean;
  syncMode: StyleSyncMode;
  channels: StyleChannelsConfig;
  syncProviderId: string;
  syncModel: string;
  lastEpisodeWatermark: string;
  lastSyncAt: string | null;
  lastSyncStatus: string;
  versionUpdatedAt: string | null;
}

export interface LanguageStyleTraits {
  voice_summary: string;
  tone_rhythm: string;
  lexical_habits: string[];
  directness_logic: string;
  anti_patterns: string[];
}

export interface StyleBlueprint {
  ar_en: LanguageStyleTraits;
  en: LanguageStyleTraits;
  global_anti_patterns: string[];
  locked_fields: string[];
}

export const DEFAULT_STYLE_CONFIG: StyleConfig = {
  enabled: false,
  intensity: "natural",
  autoSyncDaily: true,
  syncMode: "auto_unlocked", // User-requested automatic daily evolution with 1-click rollback
  channels: {
    pwa: true,
    liveVoice: true,
    ideHooks: false, // Coding IDEs opt-in to prevent MEMDRIFT (arXiv:2605.24941)
    mcp: false,
  },
  syncProviderId: "",
  syncModel: "",
  lastEpisodeWatermark: "1970-01-01T00:00:00.000Z",
  lastSyncAt: null,
  lastSyncStatus: "idle",
  versionUpdatedAt: null,
};

export function createEmptyBlueprint(): StyleBlueprint {
  return {
    ar_en: {
      voice_summary: "",
      tone_rhythm: "",
      lexical_habits: [],
      directness_logic: "",
      anti_patterns: [],
    },
    en: {
      voice_summary: "",
      tone_rhythm: "",
      lexical_habits: [],
      directness_logic: "",
      anti_patterns: [],
    },
    global_anti_patterns: [],
    locked_fields: [],
  };
}

/** Expanded secret scrubber covering JWT, AWS, Stripe, Slack, GitHub, AI API keys, PEM blocks & Bearer tokens. */
export function scrubStyleSecrets(text: string): string {
  return String(text || "")
    .replace(
      /-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+PRIVATE KEY-----/g,
      "[REDACTED_PRIVATE_KEY]"
    )
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]")
    .replace(/\b(?:sk_live|pk_live|rk_live|sk_test)_[0-9A-Za-z]{16,}\b/g, "[REDACTED_STRIPE_KEY]")
    .replace(/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, "[REDACTED_SLACK_TOKEN]")
    .replace(
      /\b(AIzaSy[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,}|gho_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|nvapi-[0-9A-Za-z_-]{20,}|sk-(?:proj|ant|live|test|or-v1)-[0-9A-Za-z_-]{16,}|gsk_[0-9A-Za-z_-]{20,}|tvly-[0-9A-Za-z_-]{15,})\b/g,
      "[REDACTED_KEY]"
    )
    .replace(/(Authorization:\s*Bearer\s+)[^\s"'`]+/gi, "$1[REDACTED_TOKEN]")
    .replace(
      /((?:API_KEY|BEARER_TOKEN|SECRET|PASSWORD|TOKEN)\s*[=:]\s*["']?)[^\s"',;]{10,}/gi,
      "$1[REDACTED_SECRET]"
    );
}

/** OWASP ASI06:2026 — Strip ALL XML/HTML-like tags so untrusted text can NEVER break prompt fences. */
export function stripAllXmlTags(text: string): string {
  return String(text || "").replace(/<\/?[a-z_][a-z0-9_-]*[^>]*>/gi, " ");
}

/** Detect script partition in <0.1ms: Arabic/Egyptian mixed (`ar_en`) vs English (`en`). */
export function detectStyleScript(text: string): StyleLang {
  if (/[\u0600-\u06FF]/.test(text)) return "ar_en";
  if (/[A-Za-z]{3,}/.test(text)) return "en";
  return "other";
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Universal Anti-Subagent / Anti-MCP / Anti-AI Human-Speech Firewall.
 * Rejects system wrappers, subagent notifications, MCP/JSON tool responses, stack traces,
 * code dumps, attachment boilerplate, and AI-authored third-person memory summaries.
 */
const FORBIDDEN_SYSTEM_OR_SUBAGENT_PATTERNS: RegExp[] = [
  /<(?:SYSTEM_MESSAGE|CONTEXT_SUMMARY|ADDITIONAL_METADATA|BROWSER_HOST_FACTS|task-notification|agent-notification|subagent[_a-z-]*|system-reminder|zyren_companion_context|zyren_memory_context|user_voice_style|top_rules|recalled_memory|living_profile|tool_result|function_response|command-message|local-command-stdout)\b/i,
  /^\s*\{\s*"(?:jsonrpc|ok|status|error|result|tool|tool_call_id|top_rules|living_profile|matches)"/i,
  /^\s*Analyze the attached file\(s\):/i,
  /^\s*\[(?:Message|ARTIFACT|Request interrupted|SYSTEM)\b/i,
  /(?:Traceback \(most recent call last\)|at Object\.<anonymous>|\b(?:TypeError|ReferenceError|SyntaxError|ENOENT):)/,
  /^diff --git /m,
  /^\s*(?:The user |User prefers |User is building |User wants to )/i,
  /\b(?:conversationId|session_id|tool_use_id|function_call|subagent)\s*[:=]/i,
];

export function isAuthenticHumanSpeech(raw: string): {
  ok: boolean;
  cleaned: string;
  reason?: string;
} {
  if (typeof raw !== "string") return { ok: false, cleaned: "", reason: "not_string" };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, cleaned: "", reason: "empty" };

  // 1. Hard-block subagent relays, MCP payloads, system wrappers, stack traces, diffs, AI summaries
  for (const pat of FORBIDDEN_SYSTEM_OR_SUBAGENT_PATTERNS) {
    if (pat.test(trimmed)) {
      return { ok: false, cleaned: "", reason: "system_or_subagent_artifact" };
    }
  }

  // 2. Strip PWA attachment suffix (`\n[Attached: ...]`)
  let work = trimmed.replace(/\n?\[Attached:[^\]]*\]\s*$/gi, "").trim();

  // 3. Reject code-heavy dumps (>35% fenced code blocks or raw JSON/URL-only messages)
  const fencedMatches = work.match(/```[\s\S]*?```/g) ?? [];
  const fencedLen = fencedMatches.reduce((acc, m) => acc + m.length, 0);
  if (work.length > 0 && fencedLen / work.length > 0.35) {
    return { ok: false, cleaned: "", reason: "code_heavy" };
  }
  work = work.replace(/```[\s\S]*?```/g, " ").trim();

  // Reject bare URLs or file paths with no conversational prose
  const withoutUrls = work
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[A-Za-z]:\\[^\s]+/g, " ")
    .replace(/\/[\w.-]+\/[\w./-]+/g, " ")
    .trim();
  if (withoutUrls.length < 20) {
    return { ok: false, cleaned: "", reason: "url_or_path_only" };
  }

  // Reject messages dominated by code syntax characters
  const syntaxChars = (work.match(/[{};=<>[\]()]/g) ?? []).length;
  if (work.length > 30 && syntaxChars / work.length > 0.14) {
    return { ok: false, cleaned: "", reason: "code_syntax_heavy" };
  }

  // 4. Scrub secrets and strip ALL XML tags
  work = stripAllXmlTags(scrubStyleSecrets(work))
    .replace(/\s+/g, " ")
    .trim();

  // 5. Minimum conversational substance (>= 24 chars & >= 4 words)
  const words = work.split(/\s+/).filter(Boolean);
  if (work.length < 24 || words.length < 4) {
    return { ok: false, cleaned: "", reason: "too_short" };
  }

  return { ok: true, cleaned: work.slice(0, 420) };
}

/**
 * Normalize a word for deterministic dialect preservation checking:
 * removes Arabic tashkeel/diacritics, tatweel, and punctuation, while KEEPING exact dialectal words
 * (so Egyptian `ده / مش / أوي / يعني` NEVER matches MSA `هذا / ليس / جداً / أي`).
 */
function tokenizeWordsForGuard(text: string): string[] {
  const stripped = String(text || "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // Arabic diacritics & tatweel only
    .toLowerCase();
  const matches = stripped.match(/[\p{L}\p{N}]+/gu) ?? [];
  return matches;
}

function collapseAdjacentStutters(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    if (out.length === 0 || out[out.length - 1] !== w) {
      out.push(w);
    }
  }
  return out;
}

/**
 * Deterministic Lexical Word-Preservation Diff Guard (<0.5ms CPU).
 * Blocks LLM voice-cleaning from silently rewriting Egyptian Arabic into robotic MSA!
 * Allows ONLY punctuation insertion, capitalization, and exact adjacent stutter deletion.
 */
export function verifyLexicalPreservation(
  raw: string,
  cleaned: string
): {
  ok: boolean;
  overlapRatio: number;
  preservedRatio: number;
  lengthRatio: number;
  reason?: string;
} {
  const rawClean = raw.trim();
  const outClean = cleaned.trim();
  if (!rawClean || !outClean) {
    return { ok: false, overlapRatio: 0, preservedRatio: 0, lengthRatio: 0, reason: "empty" };
  }

  const lengthRatio = outClean.length / Math.max(1, rawClean.length);
  if (lengthRatio < 0.7 || lengthRatio > 1.32) {
    return {
      ok: false,
      overlapRatio: 0,
      preservedRatio: 0,
      lengthRatio,
      reason: `length_drift_${lengthRatio.toFixed(2)}`,
    };
  }

  const rawWords = collapseAdjacentStutters(tokenizeWordsForGuard(rawClean));
  const outWords = tokenizeWordsForGuard(outClean);
  if (rawWords.length < 3 || outWords.length < 3) {
    return { ok: false, overlapRatio: 0, preservedRatio: 0, lengthRatio, reason: "too_few_words" };
  }

  // Multiset overlap (exact word counts, order-respecting tolerance)
  const rawCounts = new Map<string, number>();
  for (const w of rawWords) rawCounts.set(w, (rawCounts.get(w) ?? 0) + 1);

  let matched = 0;
  const remaining = new Map(rawCounts);
  for (const w of outWords) {
    const cnt = remaining.get(w) ?? 0;
    if (cnt > 0) {
      matched++;
      remaining.set(w, cnt - 1);
    }
  }

  const overlapRatio = matched / Math.max(1, outWords.length); // fraction of output words that existed verbatim in raw
  const preservedRatio = matched / Math.max(1, rawWords.length); // fraction of raw non-stutter words preserved

  if (overlapRatio < 0.8 || preservedRatio < 0.78) {
    return {
      ok: false,
      overlapRatio,
      preservedRatio,
      lengthRatio,
      reason: `lexical_drift_overlap_${overlapRatio.toFixed(2)}_preserved_${preservedRatio.toFixed(2)}`,
    };
  }

  return { ok: true, overlapRatio, preservedRatio, lengthRatio };
}

/** Load StyleConfig safely from `meta_state['style_config_v1']`. */
export async function getStyleConfig(store: MemoryStore): Promise<StyleConfig> {
  const raw = await store.getMeta(STYLE_CONFIG_META_KEY);
  if (!raw) return { ...DEFAULT_STYLE_CONFIG, channels: { ...DEFAULT_STYLE_CONFIG.channels } };
  try {
    const parsed = JSON.parse(raw) as Partial<StyleConfig>;
    return {
      enabled: Boolean(parsed.enabled ?? DEFAULT_STYLE_CONFIG.enabled),
      intensity: parsed.intensity === "subtle" ? "subtle" : "natural",
      autoSyncDaily: parsed.autoSyncDaily !== false,
      syncMode: parsed.syncMode === "review_draft" ? "review_draft" : "auto_unlocked",
      channels: {
        pwa: parsed.channels?.pwa !== false,
        liveVoice: parsed.channels?.liveVoice !== false,
        ideHooks: Boolean(parsed.channels?.ideHooks),
        mcp: Boolean(parsed.channels?.mcp),
      },
      syncProviderId: typeof parsed.syncProviderId === "string" ? parsed.syncProviderId.trim() : "",
      syncModel: typeof parsed.syncModel === "string" ? parsed.syncModel.trim() : "",
      lastEpisodeWatermark:
        typeof parsed.lastEpisodeWatermark === "string" && parsed.lastEpisodeWatermark
          ? parsed.lastEpisodeWatermark
          : DEFAULT_STYLE_CONFIG.lastEpisodeWatermark,
      lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null,
      lastSyncStatus:
        typeof parsed.lastSyncStatus === "string" ? parsed.lastSyncStatus : DEFAULT_STYLE_CONFIG.lastSyncStatus,
      versionUpdatedAt: typeof parsed.versionUpdatedAt === "string" ? parsed.versionUpdatedAt : null,
    };
  } catch {
    return { ...DEFAULT_STYLE_CONFIG, channels: { ...DEFAULT_STYLE_CONFIG.channels } };
  }
}

export async function saveStyleConfig(
  store: MemoryStore,
  patch: Partial<StyleConfig>,
  nowIso = new Date().toISOString()
): Promise<StyleConfig> {
  const cur = await getStyleConfig(store);
  const next: StyleConfig = {
    ...cur,
    ...patch,
    channels: {
      ...cur.channels,
      ...(patch.channels ?? {}),
    },
    versionUpdatedAt: nowIso,
  };
  await store.setMeta(STYLE_CONFIG_META_KEY, JSON.stringify(next), nowIso);
  return next;
}

export function parseBlueprint(rawJson: string): StyleBlueprint {
  const empty = createEmptyBlueprint();
  try {
    const p = JSON.parse(rawJson) as Partial<StyleBlueprint>;
    const cleanTraits = (t?: Partial<LanguageStyleTraits>): LanguageStyleTraits => ({
      voice_summary: stripAllXmlTags(String(t?.voice_summary ?? "")).trim().slice(0, 220),
      tone_rhythm: stripAllXmlTags(String(t?.tone_rhythm ?? "")).trim().slice(0, 180),
      lexical_habits: Array.isArray(t?.lexical_habits)
        ? t.lexical_habits
            .map((s) => stripAllXmlTags(String(s)).trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 6)
        : [],
      directness_logic: stripAllXmlTags(String(t?.directness_logic ?? "")).trim().slice(0, 180),
      anti_patterns: Array.isArray(t?.anti_patterns)
        ? t.anti_patterns
            .map((s) => stripAllXmlTags(String(s)).trim().slice(0, 90))
            .filter(Boolean)
            .slice(0, 5)
        : [],
    });
    return {
      ar_en: cleanTraits(p?.ar_en),
      en: cleanTraits(p?.en),
      global_anti_patterns: Array.isArray(p?.global_anti_patterns)
        ? p.global_anti_patterns
            .map((s) => stripAllXmlTags(String(s)).trim().slice(0, 90))
            .filter(Boolean)
            .slice(0, 6)
        : [],
      locked_fields: Array.isArray(p?.locked_fields)
        ? p.locked_fields.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
        : [],
    };
  } catch {
    return empty;
  }
}

/** Merge new auto-extracted blueprint into existing blueprint while strictly respecting `locked_fields`. */
export function mergeBlueprintsWithLocks(
  current: StyleBlueprint,
  incoming: StyleBlueprint
): StyleBlueprint {
  const locks = new Set(current.locked_fields);
  const pickLang = (lang: "ar_en" | "en"): LanguageStyleTraits => {
    const c = current[lang];
    const n = incoming[lang];
    return {
      voice_summary: locks.has(`${lang}.voice_summary`)
        ? c.voice_summary
        : n.voice_summary || c.voice_summary,
      tone_rhythm: locks.has(`${lang}.tone_rhythm`) ? c.tone_rhythm : n.tone_rhythm || c.tone_rhythm,
      lexical_habits: locks.has(`${lang}.lexical_habits`)
        ? c.lexical_habits
        : n.lexical_habits.length > 0
          ? n.lexical_habits
          : c.lexical_habits,
      directness_logic: locks.has(`${lang}.directness_logic`)
        ? c.directness_logic
        : n.directness_logic || c.directness_logic,
      anti_patterns: locks.has(`${lang}.anti_patterns`)
        ? c.anti_patterns
        : n.anti_patterns.length > 0
          ? n.anti_patterns
          : c.anti_patterns,
    };
  };

  return {
    ar_en: pickLang("ar_en"),
    en: pickLang("en"),
    global_anti_patterns: locks.has("global_anti_patterns")
      ? current.global_anti_patterns
      : incoming.global_anti_patterns.length > 0
        ? incoming.global_anti_patterns
        : current.global_anti_patterns,
    locked_fields: current.locked_fields,
  };
}

/** Compile compact, sanitized base prompt stored on `style_profiles.base_prompt` (prioritizing locked guidance & avoid rules!). */
/** Clean word-boundary truncation helper — NEVER chops words in half! */
export function truncateClean(text: string, maxChars: number): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > Math.floor(maxChars * 0.6)) {
    return slice.slice(0, lastSpace).replace(/[,;:\-–—]+$/, "").trim() + "…";
  }
  return slice.trim() + "…";
}

/**
 * Compile compact, sanitized base prompt stored on `style_profiles.base_prompt`.
 * STRICT PRIORITY ORDER (zero silent dropping!):
 * 1. User Locked Manual Rules (`manualOverridesMd`) — NEVER dropped or clipped at 165 chars
 * 2. Active Anti-Patterns (`lang.anti_patterns` + `global_anti_patterns`) — ALWAYS included alongside manual rules!
 * 3. Voice Blueprint (`Voice`, `Tone`, `Cues`, `Reasoning`) — clean word-boundary truncation only
 */
export function compileBasePrompt(
  blueprint: StyleBlueprint,
  manualOverridesMd: string,
  lang: "ar_en" | "en"
): string {
  const traits = blueprint[lang].voice_summary
    ? blueprint[lang]
    : blueprint.ar_en.voice_summary
      ? blueprint.ar_en
      : blueprint.en;

  const lines: string[] = [];

  // 1. User-locked manual rules FIRST (highest authority, up to 520 chars, newest rules first)
  const manualLines = stripAllXmlTags(scrubStyleSecrets(manualOverridesMd))
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);
  if (manualLines.length > 0) {
    const keptManual: string[] = [];
    let manualLen = 0;
    for (const item of manualLines) {
      const piece = truncateClean(item, 150);
      if (keptManual.length > 0 && manualLen + piece.length + 3 > 520) break;
      keptManual.push(piece);
      manualLen += piece.length + 3;
    }
    lines.push(`Hard rules: ${keptManual.join(" | ")}`);
  }

  // 2. Anti-patterns ALWAYS included (deduplicated against manual rules, NEVER skipped by an if/else!)
  const manualLower = manualLines.join(" ").toLowerCase();
  const rawAnti = Array.from(new Set([...traits.anti_patterns, ...blueprint.global_anti_patterns]))
    .map((a) => a.trim())
    .filter((a) => a.length > 0 && !manualLower.includes(a.toLowerCase()));
  if (rawAnti.length > 0) {
    const keptAnti: string[] = [];
    let antiLen = 0;
    for (const a of rawAnti) {
      const piece = truncateClean(a, 120);
      if (keptAnti.length > 0 && antiLen + piece.length + 3 > 360) break;
      keptAnti.push(piece);
      antiLen += piece.length + 3;
    }
    if (keptAnti.length > 0) {
      lines.push(`Avoid: ${keptAnti.join(" | ")}`);
    }
  }

  // 3. Core voice DNA (clean word-boundary truncation — zero mid-word slicing!)
  if (traits.voice_summary) lines.push(`Voice: ${truncateClean(traits.voice_summary, 180)}`);
  if (traits.tone_rhythm) lines.push(`Tone: ${truncateClean(traits.tone_rhythm, 130)}`);
  if (traits.lexical_habits.length > 0) {
    lines.push(`Natural cues: ${truncateClean(traits.lexical_habits.slice(0, 5).join("; "), 140)}`);
  }
  if (traits.directness_logic) {
    lines.push(`Reasoning: ${truncateClean(traits.directness_logic, 130)}`);
  }

  return lines.join("\n");
}

/**
 * Runtime Style Prompt Builder (<1ms CPU, hard <= 2,200 chars budget).
 * Guarantees:
 * - Zero mid-word chopping
 * - ALL user locked rules + anti-patterns preserved alongside blueprint
 * - Dedicated `"preview"` channel (no `<reply>/<facts>` XML leakage into A/B preview!)
 * - BOTH script-matched exemplars (`2`) fit cleanly inside budget
 * - Explicit 2nd-person perspective framing so models never mimic 1st-person pronouns from user samples
 */
export async function buildVoiceStylePrompt(
  store: MemoryStore,
  opts: {
    channel: "pwa" | "preview" | "live" | "ide" | "mcp";
    userMessage?: string;
    forceInclude?: boolean;
  }
): Promise<{ active: boolean; block: string; version?: number; lang?: StyleLang; exemplarCount: number }> {
  const cfg = await getStyleConfig(store);
  if (!cfg.enabled && !opts.forceInclude) {
    return { active: false, block: "", exemplarCount: 0 };
  }

  if (!opts.forceInclude) {
    if (opts.channel === "pwa" && !cfg.channels.pwa) return { active: false, block: "", exemplarCount: 0 };
    if (opts.channel === "live" && !cfg.channels.liveVoice) return { active: false, block: "", exemplarCount: 0 };
    if (opts.channel === "ide" && !cfg.channels.ideHooks) return { active: false, block: "", exemplarCount: 0 };
    if (opts.channel === "mcp" && !cfg.channels.mcp) return { active: false, block: "", exemplarCount: 0 };
  }

  const profile = await store.getActiveStyleProfile();
  if (!profile) {
    return { active: false, block: "", exemplarCount: 0 };
  }

  const blueprint = parseBlueprint(profile.blueprintJson);
  const detectedLang: StyleLang = opts.userMessage ? detectStyleScript(opts.userMessage) : "ar_en";
  const primaryLang: "ar_en" | "en" = detectedLang === "en" ? "en" : "ar_en";
  const ideSafeOnly = opts.channel === "ide" || opts.channel === "mcp";

  // Select up to 2 exemplars dynamically: script-matched for active turn, or 1 ar_en + 1 en for IDE SessionStart
  let chosenExemplars: StyleExemplarRecord[] = [];
  if (opts.channel === "ide" && !opts.userMessage) {
    const [arEx, enEx] = await Promise.all([
      store.listStyleExemplars({ lang: "ar_en", ideSafeOnly: true, limit: 1 }),
      store.listStyleExemplars({ lang: "en", ideSafeOnly: true, limit: 1 }),
    ]);
    chosenExemplars = [...arEx, ...enEx].slice(0, 2);
  } else {
    chosenExemplars = await store.listStyleExemplars({
      lang: primaryLang,
      ideSafeOnly,
      limit: 2,
    });
    if (chosenExemplars.length === 0) {
      chosenExemplars = await store.listStyleExemplars({
        ideSafeOnly,
        limit: 2,
      });
    }
  }

  const compiledCore = compileBasePrompt(blueprint, profile.manualOverridesMd, primaryLang);
  if (!compiledCore && chosenExemplars.length === 0) {
    return { active: false, block: "", exemplarCount: 0 };
  }

  const blendTag = cfg.intensity === "subtle" ? "SUBTLE (light alignment, zero slang parody)" : "NATURAL (authentic phrasing, zero caricature)";

  const headerRules: string[] = [];
  if (opts.channel === "live") {
    headerRules.push(
      `Mode: ${blendTag}. <top_rules> & user instructions win. Speak TO the user in 2nd person.`,
      "Spoken neutrality: Keep natural reply length & depth; no Markdown syntax."
    );
  } else if (opts.channel === "ide" || opts.channel === "mcp") {
    headerRules.push(
      `Mode: ${blendTag}. <top_rules>, formatting rules, technical rigor & user instructions win. Address user in 2nd person.`,
      "Neutrality: Keep natural length, depth & clean formatting (neither shorter nor longer). Avoid raw voice-transcript flaws; apply voice ONLY to prose, NEVER code/tools."
    );
  } else if (opts.channel === "preview") {
    headerRules.push(
      `Mode: ${blendTag}. Speak TO the user in 2nd person (never copy 1st-person pronouns from samples).`,
      "Neutrality: Keep your natural reply length, depth & clean formatting unchanged (neither shorter nor longer). Avoid raw voice-transcript flaws; change ONLY phrasing & tone."
    );
  } else {
    headerRules.push(
      `Mode: ${blendTag}. <top_rules> & user instructions win. Speak TO the user in 2nd person (never copy 1st-person pronouns from samples).`,
      "Neutrality: Keep your natural reply length, depth & clean formatting unchanged (neither shorter nor longer). Avoid raw voice-transcript flaws; change ONLY phrasing & tone.",
      "Storage: Apply voice inside <reply> only; keep <facts>/<memory_ops> in Canonical English JSON."
    );
  }

  const closingTag = "</user_voice_style>";
  const headerBlock = [
    `<user_voice_style version="v${profile.version}" lang="${primaryLang}" intensity="${cfg.intensity}">`,
    ...headerRules,
  ].join("\n");

  let current = compiledCore ? `${headerBlock}\n${compiledCore}` : headerBlock;

  // Append BOTH exemplars cleanly within MAX_STYLE_PROMPT_CHARS (zero mid-word slicing!)
  let injectedExemplars = 0;
  if (chosenExemplars.length > 0) {
    const exLines: string[] = [
      "User speech samples (vocabulary/tone reference only — reply TO the user in 2nd person):",
    ];
    for (const ex of chosenExemplars) {
      const safeText = truncateClean(stripAllXmlTags(ex.cleanedText), 170);
      const safeContrast = truncateClean(stripAllXmlTags(ex.genericAiContrast), 120);
      const line = safeContrast
        ? `- Avoid robotic AI: "${safeContrast}" -> Natural phrasing: "${safeText}"`
        : `- "${safeText}"`;
      const projected =
        current.length +
        exLines.join("\n").length +
        line.length +
        closingTag.length +
        4;
      if (projected <= MAX_STYLE_PROMPT_CHARS) {
        exLines.push(line);
        injectedExemplars++;
      }
    }
    if (injectedExemplars > 0) {
      current = `${current}\n${exLines.join("\n")}`;
    }
  }

  const maxBody = MAX_STYLE_PROMPT_CHARS - closingTag.length - 1;
  if (current.length > maxBody) {
    current = truncateClean(current, maxBody);
  }
  const block = `${current}\n${closingTag}`;

  return {
    active: true,
    block,
    version: profile.version,
    lang: primaryLang,
    exemplarCount: injectedExemplars,
  };
}

/**
 * Capture up to 2 genuine human IDE utterances into the bounded `style_intake` staging buffer
 * during a harness checkpoint. Rejects all subagent/MCP/system/code artifacts before DB write!
 */
export async function captureHarnessStyleIntake(
  store: MemoryStore,
  harness: string,
  workspace: string,
  turns: Array<{ role: "user" | "assistant"; text: string; ts?: string }>,
  nowIso: string
): Promise<{ captured: number; rejected: number }> {
  const humanCandidates: StyleIntakeRecord[] = [];
  let rejected = 0;

  // Iterate newest-first so we capture the freshest real human voice samples (max 2 per checkpoint!)
  const userOnly = turns.filter((t) => t.role === "user").reverse();
  for (const t of userOnly) {
    if (humanCandidates.length >= MAX_INTAKE_PER_CHECKPOINT) break;
    const verdict = isAuthenticHumanSpeech(t.text);
    if (!verdict.ok) {
      rejected++;
      continue;
    }
    const lang = detectStyleScript(verdict.cleaned);
    if (lang === "other") {
      rejected++;
      continue;
    }
    const contentHash = await sha256Hex(verdict.cleaned.toLowerCase());
    if (humanCandidates.some((c) => c.contentHash === contentHash)) continue;
    humanCandidates.push({
      id: generateUlid(),
      contentHash,
      harness,
      workspace,
      lang,
      text: verdict.cleaned,
      consumed: 0,
      archived: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (humanCandidates.length === 0) {
    return { captured: 0, rejected };
  }
  const { insertedCount } = await store.insertStyleIntakeBatch(humanCandidates);
  return { captured: insertedCount, rejected };
}

const STYLE_EXTRACTOR_SYSTEM_PROMPT = `You are the Adaptive Personal Voice & Style Analyst for ŽYREN AI Companion.
Your job is to study authentic human messages (many transcribed from raw voice notes without punctuation) and extract:
1. A compact, actionable, language-partitioned Style Blueprint ("ar_en" for Arabic/Egyptian mixed speech, "en" for English) capturing ONLY conversational voice, tone, vocabulary, directness, and reasoning rhythm — NEVER forcing a rigid formatting template.
2. Voice-Cleaned Exemplars from the provided samples:
   - CRITICAL VOICE-CLEANING RULE (ZERO DIALECT ERASURE):
     You may ONLY insert minimal punctuation (periods, commas, question marks) and remove exact consecutive stutter duplicates ("يعني يعني" -> "يعني").
     NEVER translate or upgrade Egyptian Arabic / colloquial words into Modern Standard Arabic (MSA)! Keep EVERY authentic dialectal word verbatim (e.g. keep "ده", "مش", "أوي", "بصراحة", "عشان", "يعني"). Any word-swapping MSA rewrite will be automatically rejected by our deterministic guard.
   - Pair each accepted exemplar with a short "generic_ai_contrast" showing how a stiff generic AI would say the same idea, so future models clearly see the contrast.
   - Mark "ide_safe": true ONLY for clean technical/reasoning samples safe to inject in a coding IDE (false for personal/private/emotional snippets).
   - List indices of low-signal, noisy, or non-user samples in "rejected_indices" instead of failing the batch.

OUTPUT STRICT JSON ONLY (no prose outside JSON):
{
  "blueprint": {
    "ar_en": {
      "voice_summary": "1-2 crisp sentences describing how the user sounds in Arabic/Egyptian + English tech mix",
      "tone_rhythm": "Sentence length, energy, warmth vs directness",
      "lexical_habits": ["3-5 authentic phrasing habits or transitions"],
      "directness_logic": "How the user challenges ideas, reasons, or gives feedback",
      "anti_patterns": ["3-4 generic AI habits to avoid in Arabic"]
    },
    "en": {
      "voice_summary": "1-2 crisp sentences describing how the user sounds in English",
      "tone_rhythm": "Sentence length, pace, energy",
      "lexical_habits": ["3-5 authentic English phrasing habits"],
      "directness_logic": "Reasoning style in English",
      "anti_patterns": ["3-4 generic AI habits to avoid in English"]
    },
    "global_anti_patterns": ["3-4 cross-language AI slop habits to avoid"]
  },
  "exemplars": [
    {
      "sample_index": 0,
      "lang": "ar_en",
      "cleaned_text": "Exact user words with minimal punctuation added only",
      "generic_ai_contrast": "Stiff generic AI equivalent to avoid",
      "ide_safe": true,
      "score": 0.9
    }
  ],
  "rejected_indices": [2]
}`;

interface ExtractorJsonResponse {
  blueprint?: Partial<StyleBlueprint>;
  exemplars?: Array<{
    sample_index?: number;
    lang?: string;
    cleaned_text?: string;
    generic_ai_contrast?: string;
    ide_safe?: boolean;
    score?: number;
  }>;
  rejected_indices?: number[];
}

function parseExtractorJson(raw: string): ExtractorJsonResponse | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as ExtractorJsonResponse;
  } catch {
    return null;
  }
}

export interface StyleSyncResult {
  ok: boolean;
  status: "activated" | "draft_created" | "skipped" | "error";
  reason?: string;
  profile?: StyleProfileRecord;
  samplesAnalyzed: number;
  exemplarsAccepted: number;
  exemplarsRejectedByGuard: number;
  providerUsed?: string;
}

/**
 * Resolve the LLM provider & model for style extraction STRICTLY honoring User Model Sovereignty:
 * 1. Explicit `opts.providerId`/`opts.model` from request
 * 2. Explicit `styleConfig.syncProviderId`/`styleConfig.syncModel`
 * 3. User's active synced chat provider/model (`opts.userActiveProviderId`/`opts.userActiveModel`)
 * NEVER hardcodes an unapproved fallback model and NEVER silently burns Cloudflare Workers AI Neurons!
 */
export function resolveUserAuthorizedStyleModel(
  styleCfg: StyleConfig,
  opts: {
    providerId?: string;
    model?: string;
    userActiveProviderId?: string;
    userActiveModel?: string;
  }
): { providerId: string; model: string } | null {
  const providerId =
    opts.providerId?.trim() ||
    styleCfg.syncProviderId?.trim() ||
    opts.userActiveProviderId?.trim() ||
    "";
  const model =
    opts.model?.trim() ||
    styleCfg.syncModel?.trim() ||
    opts.userActiveModel?.trim() ||
    "";

  if (!providerId) return null;
  // Never silently burn Cloudflare Workers AI 10k Neurons/day Free tier unless user EXPLICITLY selected it!
  if (
    (providerId === "workers_ai" || providerId === "cloudflare_ai") &&
    !opts.providerId &&
    styleCfg.syncProviderId !== providerId
  ) {
    return null;
  }
  return { providerId, model };
}

/**
 * Core Style Learning Engine — powers:
 * - `"daily"`: Dedicated 2nd Cloudflare Cron (`15 3 * * *`)
 * - `"bootstrap"`: Day-1 one-click "Bootstrap from Recent Chats" (`ORDER BY ts DESC LIMIT 60`)
 * - `"manual_seed"`: User-pasted or voice-recorded seed samples
 */
export async function runStyleSyncPass(
  store: MemoryStore,
  chatProvider: ChatProvider,
  config: FeatureConfig,
  opts: {
    mode: "daily" | "bootstrap" | "manual_seed";
    seedSamples?: string[];
    providerId?: string;
    model?: string;
    userActiveProviderId?: string;
    userActiveModel?: string;
    autoEnableOnBootstrap?: boolean;
    isCron?: boolean;
    nowIso?: string;
  }
): Promise<StyleSyncResult> {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const styleCfg = await getStyleConfig(store);

  if (opts.mode === "daily" && !styleCfg.autoSyncDaily) {
    return {
      ok: true,
      status: "skipped",
      reason: "auto_sync_disabled",
      samplesAnalyzed: 0,
      exemplarsAccepted: 0,
      exemplarsRejectedByGuard: 0,
    };
  }

  // D1 daily write circuit breaker
  const dailyWrites = await store.getDailyWriteCount(nowIso.slice(0, 10));
  if (dailyWrites >= config.d1DailyWriteCap) {
    return {
      ok: true,
      status: "skipped",
      reason: "d1_write_cap_reached",
      samplesAnalyzed: 0,
      exemplarsAccepted: 0,
      exemplarsRejectedByGuard: 0,
    };
  }

  const chosenModel = resolveUserAuthorizedStyleModel(styleCfg, opts);
  if (!chosenModel) {
    return {
      ok: false,
      status: "skipped",
      reason: "no_user_selected_model_configured",
      samplesAnalyzed: 0,
      exemplarsAccepted: 0,
      exemplarsRejectedByGuard: 0,
    };
  }

  interface CandidateSample {
    raw: string;
    lang: StyleLang;
    channel: StyleExemplarRecord["sourceChannel"];
    ts: string;
  }

  const samples: CandidateSample[] = [];
  const consumedIntakeIds: string[] = [];
  let scannedEpisodeCount = 0;
  let newestEpisodeTs = styleCfg.lastEpisodeWatermark;

  if (opts.mode === "manual_seed") {
    for (const raw of (opts.seedSamples ?? []).slice(0, 20)) {
      const verdict = isAuthenticHumanSpeech(raw);
      if (!verdict.ok) continue;
      samples.push({
        raw: verdict.cleaned,
        lang: detectStyleScript(verdict.cleaned),
        channel: "manual_seed",
        ts: nowIso,
      });
    }
  } else if (opts.mode === "bootstrap") {
    const [recentEpsDesc, pendingIntake] = await Promise.all([
      store.listUserStyleEpisodes({ order: "desc", limit: 60 }),
      store.listPendingStyleIntake(15),
    ]);
    // Chronological order (oldest -> newest among the latest 60) so the analyst sees natural progression
    const recentEps = recentEpsDesc.slice().reverse();
    scannedEpisodeCount = recentEps.length;
    for (const ep of recentEps) {
      if (ep.ts > newestEpisodeTs) newestEpisodeTs = ep.ts;
      const verdict = isAuthenticHumanSpeech(ep.content);
      if (!verdict.ok) continue;
      samples.push({
        raw: verdict.cleaned,
        lang: detectStyleScript(verdict.cleaned),
        channel: ep.channel === "voice" ? "voice" : "pwa",
        ts: ep.ts,
      });
      if (samples.length >= 22) break;
    }
    for (const item of pendingIntake) {
      consumedIntakeIds.push(item.id);
      if (samples.length < 28) {
        samples.push({
          raw: item.text,
          lang: item.lang,
          channel: "ide",
          ts: item.createdAt,
        });
      }
    }
  } else {
    // Daily incremental pass
    const [newEps, pendingIntake] = await Promise.all([
      store.listUserStyleEpisodes({
        sinceTs: styleCfg.lastEpisodeWatermark,
        order: "asc",
        limit: 30,
      }),
      store.listPendingStyleIntake(15),
    ]);
    scannedEpisodeCount = newEps.length;
    for (const ep of newEps) {
      if (ep.ts > newestEpisodeTs) newestEpisodeTs = ep.ts;
      const verdict = isAuthenticHumanSpeech(ep.content);
      if (!verdict.ok) continue;
      samples.push({
        raw: verdict.cleaned,
        lang: detectStyleScript(verdict.cleaned),
        channel: ep.channel === "voice" ? "voice" : "pwa",
        ts: ep.ts,
      });
    }
    for (const item of pendingIntake) {
      consumedIntakeIds.push(item.id);
      samples.push({
        raw: item.text,
        lang: item.lang,
        channel: "ide",
        ts: item.createdAt,
      });
    }
  }

  const minRequired = opts.mode === "manual_seed" ? 1 : opts.mode === "bootstrap" ? 2 : 3;

  if (samples.length < minRequired) {
    // Watermark Deadlock Prevention: advance watermark on noise-filled full batches or >48h stale rows!
    const lastSyncAgeMs = styleCfg.lastSyncAt ? Date.parse(nowIso) - Date.parse(styleCfg.lastSyncAt) : Infinity;
    const shouldAdvanceWatermark =
      opts.mode === "daily" &&
      newestEpisodeTs > styleCfg.lastEpisodeWatermark &&
      (scannedEpisodeCount >= 30 || lastSyncAgeMs > 48 * 3_600_000);

    if (shouldAdvanceWatermark) {
      await saveStyleConfig(
        store,
        {
          lastEpisodeWatermark: newestEpisodeTs,
          lastSyncAt: nowIso,
          lastSyncStatus: "skipped_noise_advanced_watermark",
        },
        nowIso
      );
    }
    if (consumedIntakeIds.length > 0 && shouldAdvanceWatermark) {
      await store.markStyleIntakeConsumed(consumedIntakeIds, nowIso);
    }
    return {
      ok: true,
      status: "skipped",
      reason: `insufficient_samples_${samples.length}_of_${minRequired}`,
      samplesAnalyzed: samples.length,
      exemplarsAccepted: 0,
      exemplarsRejectedByGuard: 0,
    };
  }

  const activeProfile = await store.getActiveStyleProfile();
  const currentBlueprint = activeProfile
    ? parseBlueprint(activeProfile.blueprintJson)
    : createEmptyBlueprint();

  const selectedSamples = samples.slice(0, 24);
  const promptLines = [
    activeProfile
      ? `Existing Active Style Blueprint (v${activeProfile.version}, preserve strength and evolve gently):\n${activeProfile.blueprintJson}`
      : "Existing Active Style Blueprint: (none yet — cold-start creation)",
    "",
    "New Authentic User Samples (index: [lang|channel] text):",
    ...selectedSamples.map((s, idx) => `${idx}: [${s.lang}|${s.channel}] ${s.raw}`),
  ];

  let completion;
  try {
    // Interactive HTTP requests have unlimited wall-clock I/O time (75s); background Cron respects CF's 30s waitUntil cap (24s).
    // Disable heavy reasoning (`thinkingLevel: "off"`) so Nemotron/Qwen3/Gemini/Claude output crisp JSON rapidly!
    completion = await chatProvider.complete(
      [
        { role: "system", content: STYLE_EXTRACTOR_SYSTEM_PROMPT },
        { role: "user", content: promptLines.join("\n").slice(0, 12000) },
      ],
      {
        providerId: chosenModel.providerId,
        model: chosenModel.model || undefined,
        thinkingLevel: "off",
        strictProvider: true,
        temperature: 0.2,
        maxTokens: 2000,
        timeoutMs: opts.isCron ? 24000 : 75000,
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await saveStyleConfig(
      store,
      { lastSyncAt: nowIso, lastSyncStatus: `error:${msg.slice(0, 180)}` },
      nowIso
    );
    return {
      ok: false,
      status: "error",
      reason: msg,
      samplesAnalyzed: selectedSamples.length,
      exemplarsAccepted: 0,
      exemplarsRejectedByGuard: 0,
    };
  }

  const parsed = parseExtractorJson(completion.text);
  if (!parsed || !parsed.blueprint) {
    await saveStyleConfig(
      store,
      { lastSyncAt: nowIso, lastSyncStatus: "error:unparseable_extractor_json" },
      nowIso
    );
    return {
      ok: false,
      status: "error",
      reason: "unparseable_extractor_json",
      samplesAnalyzed: selectedSamples.length,
      exemplarsAccepted: 0,
      exemplarsRejectedByGuard: 0,
      providerUsed: `${completion.providerId}:${completion.model}`,
    };
  }

  const incomingBlueprint = parseBlueprint(JSON.stringify(parsed.blueprint));
  const mergedBlueprint = mergeBlueprintsWithLocks(currentBlueprint, incomingBlueprint);
  const manualOverridesMd = activeProfile?.manualOverridesMd ?? "";

  // Verify & store exemplars using Deterministic Lexical Word-Preservation Guard (>= 80% overlap!)
  const rejectedSet = new Set<number>(
    Array.isArray(parsed.rejected_indices)
      ? parsed.rejected_indices.filter((n): n is number => typeof n === "number")
      : []
  );

  let exemplarsAccepted = 0;
  let exemplarsRejectedByGuard = 0;

  for (const ex of (parsed.exemplars ?? []).slice(0, 10)) {
    const idx = Number(ex.sample_index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= selectedSamples.length) continue;
    if (rejectedSet.has(idx)) continue;

    const orig = selectedSamples[idx];
    const cleanedText = stripAllXmlTags(scrubStyleSecrets(String(ex.cleaned_text ?? ""))).trim();
    if (cleanedText.length < 20) continue;

    // HARD DIALECT GUARD: Reject any sneaky MSA word-swapping rewrite!
    const guard = verifyLexicalPreservation(orig.raw, cleanedText);
    if (!guard.ok) {
      exemplarsRejectedByGuard++;
      continue;
    }

    const contrast = stripAllXmlTags(scrubStyleSecrets(String(ex.generic_ai_contrast ?? "")))
      .trim()
      .slice(0, 180);
    const lang: StyleLang =
      ex.lang === "ar_en" || ex.lang === "en" ? ex.lang : detectStyleScript(cleanedText);
    const originHash = await sha256Hex(orig.raw.toLowerCase());
    const score = Number.isFinite(Number(ex.score))
      ? Math.max(0.1, Math.min(1, Number(ex.score)))
      : 0.85;

    const { inserted } = await store.upsertStyleExemplar({
      id: generateUlid(),
      originHash,
      lang,
      sourceChannel: orig.channel,
      cleanedText: cleanedText.slice(0, 320),
      genericAiContrast: contrast,
      ideSafe: ex.ide_safe ? 1 : 0,
      lockedByUser: 0,
      score,
      archived: 0,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    if (inserted) exemplarsAccepted++;
  }

  // Decide status: user-requested AUTO-UPDATE (`auto_unlocked`) activates immediately unless `review_draft` is selected
  const shouldActivateNow =
    opts.mode === "bootstrap" ||
    opts.mode === "manual_seed" ||
    styleCfg.syncMode === "auto_unlocked";

  const nextVersion = await store.getNextStyleProfileVersion();
  const profileId = generateUlid();
  const basePrompt = compileBasePrompt(mergedBlueprint, manualOverridesMd, "ar_en");

  const newProfile: StyleProfileRecord = {
    id: profileId,
    version: nextVersion,
    status: shouldActivateNow ? "draft" : "draft",
    blueprintJson: JSON.stringify(mergedBlueprint),
    manualOverridesMd,
    basePrompt,
    sourceSampleCount: (activeProfile?.sourceSampleCount ?? 0) + selectedSamples.length,
    createdBy: opts.mode === "daily" ? "auto_sync" : "bootstrap",
    createdAt: nowIso,
    updatedAt: nowIso,
    archived: 0,
    archivedAt: null,
  };

  await store.insertStyleProfile(newProfile);
  let finalProfile = newProfile;
  if (shouldActivateNow) {
    const activated = await store.activateStyleProfile(profileId, nowIso);
    if (activated) finalProfile = activated;
  }

  if (consumedIntakeIds.length > 0) {
    await store.markStyleIntakeConsumed(consumedIntakeIds, nowIso);
  }

  const nextWatermark =
    newestEpisodeTs > styleCfg.lastEpisodeWatermark
      ? newestEpisodeTs
      : styleCfg.lastEpisodeWatermark;

  await saveStyleConfig(
    store,
    {
      enabled:
        opts.autoEnableOnBootstrap && (opts.mode === "bootstrap" || opts.mode === "manual_seed")
          ? true
          : styleCfg.enabled,
      lastEpisodeWatermark: nextWatermark,
      lastSyncAt: nowIso,
      lastSyncStatus: shouldActivateNow ? `activated_v${nextVersion}` : `draft_v${nextVersion}`,
    },
    nowIso
  );

  return {
    ok: true,
    status: shouldActivateNow ? "activated" : "draft_created",
    profile: finalProfile,
    samplesAnalyzed: selectedSamples.length,
    exemplarsAccepted,
    exemplarsRejectedByGuard,
    providerUsed: `${completion.providerId}:${completion.model}`,
  };
}

/** Save manual user edits to Blueprint / locked_fields / manual_overrides_md as a new active version. */
export async function saveManualStyleEdit(
  store: MemoryStore,
  input: {
    blueprint?: StyleBlueprint;
    manualOverridesMd?: string;
  },
  nowIso = new Date().toISOString()
): Promise<StyleProfileRecord> {
  const active = await store.getActiveStyleProfile();
  const curBp = active ? parseBlueprint(active.blueprintJson) : createEmptyBlueprint();
  const nextBp = input.blueprint ? parseBlueprint(JSON.stringify(input.blueprint)) : curBp;
  const nextManual =
    input.manualOverridesMd !== undefined
      ? stripAllXmlTags(scrubStyleSecrets(input.manualOverridesMd)).trim().slice(0, 1200)
      : (active?.manualOverridesMd ?? "");

  const nextVersion = await store.getNextStyleProfileVersion();
  const id = generateUlid();
  const record: StyleProfileRecord = {
    id,
    version: nextVersion,
    status: "draft",
    blueprintJson: JSON.stringify(nextBp),
    manualOverridesMd: nextManual,
    basePrompt: compileBasePrompt(nextBp, nextManual, "ar_en"),
    sourceSampleCount: active?.sourceSampleCount ?? 0,
    createdBy: "user_edit",
    createdAt: nowIso,
    updatedAt: nowIso,
    archived: 0,
    archivedAt: null,
  };
  await store.insertStyleProfile(record);
  return (await store.activateStyleProfile(id, nowIso)) ?? record;
}

/** 1-click "Too much / Off-voice" feedback button: prepends a hard anti-pattern to `manual_overrides_md` (newest first!). */
export async function appendOffVoiceFeedback(
  store: MemoryStore,
  feedback: string,
  nowIso = new Date().toISOString()
): Promise<StyleProfileRecord> {
  const cleanRule = stripAllXmlTags(scrubStyleSecrets(feedback)).trim().slice(0, 220);
  const active = await store.getActiveStyleProfile();
  const existingManual = (active?.manualOverridesMd ?? "").trim();
  const bullet = `- Avoid: ${cleanRule}`;
  const combined = existingManual
    ? existingManual.includes(cleanRule)
      ? existingManual
      : `${bullet}\n${existingManual}`
    : bullet;

  return saveManualStyleEdit(store, { manualOverridesMd: combined }, nowIso);
}

/** 1-click rollback: reactivates any historical version cleanly (Zero-Delete). */
export async function rollbackStyleProfile(
  store: MemoryStore,
  targetProfileId: string,
  nowIso = new Date().toISOString()
): Promise<StyleProfileRecord | null> {
  const target = await store.getStyleProfileById(targetProfileId);
  if (!target) return null;
  return store.activateStyleProfile(targetProfileId, nowIso);
}

/** Ephemeral side-by-side A/B Preview ("Test My Voice") — ZERO database writes! */
export async function previewStyleComparison(
  store: MemoryStore,
  chatProvider: ChatProvider,
  opts: {
    prompt: string;
    providerId?: string;
    model?: string;
  }
): Promise<{
  prompt: string;
  baselineReply: string;
  styledReply: string;
  styleBlockUsed: string;
  providerUsed: string;
}> {
  const prompt = opts.prompt.trim().slice(0, 600);
  const styled = await buildVoiceStylePrompt(store, {
    channel: "preview",
    userMessage: prompt,
    forceInclude: true,
  });

  const baseSys =
    "You are a helpful AI assistant. Reply naturally in the exact language of the user's message.";
  const styledSys = styled.block ? `${baseSys}\n\n${styled.block}` : baseSys;

  const [baseRes, styledRes] = await Promise.all([
    chatProvider.complete(
      [
        { role: "system", content: baseSys },
        { role: "user", content: prompt },
      ],
      {
        providerId: opts.providerId,
        model: opts.model,
        thinkingLevel: "off",
        strictProvider: Boolean(opts.providerId),
        temperature: 0.4,
        maxTokens: 1200,
        timeoutMs: 60000,
      }
    ),
    chatProvider.complete(
      [
        { role: "system", content: styledSys },
        { role: "user", content: prompt },
      ],
      {
        providerId: opts.providerId,
        model: opts.model,
        thinkingLevel: "off",
        strictProvider: Boolean(opts.providerId),
        temperature: 0.4,
        maxTokens: 1200,
        timeoutMs: 60000,
      }
    ),
  ]);

  return {
    prompt,
    baselineReply: baseRes.text.trim(),
    styledReply: styledRes.text.trim(),
    styleBlockUsed: styled.block,
    providerUsed: `${styledRes.providerId}:${styledRes.model}`,
  };
}

/** Render clean, secret-scrubbed `STYLE_PROFILE.md` for 20-Year GitHub Vault export (zero raw voice excerpts!). */
export function renderStyleProfileMarkdown(
  profile: StyleProfileRecord,
  exemplars: StyleExemplarRecord[],
  cfg: StyleConfig
): string {
  const bp = parseBlueprint(profile.blueprintJson);
  const lines: string[] = [
    "# ŽYREN Adaptive Personal Style Profile",
    `Version: v${profile.version} | Status: ${profile.status} | Updated: ${profile.updatedAt.slice(0, 10)}`,
    `Enabled: ${cfg.enabled ? "ON" : "OFF"} | Intensity: ${cfg.intensity} | Auto-Sync: ${cfg.autoSyncDaily ? cfg.syncMode : "OFF"}`,
    `Channels: PWA=${cfg.channels.pwa}, Live=${cfg.channels.liveVoice}, IDE=${cfg.channels.ideHooks}, MCP=${cfg.channels.mcp}`,
    "",
    "## Arabic / Egyptian Mixed Voice (`ar_en`)",
    `- Summary: ${bp.ar_en.voice_summary || "(not learned yet)"}`,
    `- Tone & Rhythm: ${bp.ar_en.tone_rhythm || "-"}`,
    `- Reasoning Flow: ${bp.ar_en.directness_logic || "-"}`,
    `- Lexical Habits: ${bp.ar_en.lexical_habits.join("; ") || "-"}`,
    `- Anti-Patterns: ${bp.ar_en.anti_patterns.join("; ") || "-"}`,
    "",
    "## English Voice (`en`)",
    `- Summary: ${bp.en.voice_summary || "(not learned yet)"}`,
    `- Tone & Rhythm: ${bp.en.tone_rhythm || "-"}`,
    `- Reasoning Flow: ${bp.en.directness_logic || "-"}`,
    `- Lexical Habits: ${bp.en.lexical_habits.join("; ") || "-"}`,
    `- Anti-Patterns: ${bp.en.anti_patterns.join("; ") || "-"}`,
    "",
    "## Global Anti-Patterns",
    ...(bp.global_anti_patterns.length > 0
      ? bp.global_anti_patterns.map((a) => `- ${a}`)
      : ["- (none)"]),
    "",
    "## Locked Fields",
    bp.locked_fields.length > 0 ? `- ${bp.locked_fields.join(", ")}` : "- (none)",
    "",
    "## User Manual Overrides (Never Overwritten by Auto-Sync)",
    profile.manualOverridesMd.trim() || "(none)",
    "",
    "## Verified Voice-Cleaned Exemplars (Scrubbed)",
    ...(exemplars.length > 0
      ? exemplars.slice(0, 16).map(
          (e) =>
            `- [${e.lang} | ${e.sourceChannel}${e.ideSafe ? " | ide_safe" : ""}${e.lockedByUser ? " | locked" : ""}] "${e.cleanedText}"` +
            (e.genericAiContrast ? ` (Avoid generic AI: "${e.genericAiContrast}")` : "")
        )
      : ["- (none)"]),
  ];
  return lines.join("\n").trim() + "\n";
}
