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
export const MAX_STYLE_PROMPT_CHARS = 950;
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
  runtime_register?: string;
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
      runtime_register: "",
      voice_summary: "",
      tone_rhythm: "",
      lexical_habits: [],
      directness_logic: "",
      anti_patterns: [],
    },
    en: {
      runtime_register: "",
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

/** Expanded secret scrubber covering JWT, AWS, Stripe, Slack, HuggingFace, xAI, GitHub, AI API keys, PEM blocks & Bearer tokens. */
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
      /\b(AIzaSy[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,}|gho_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|nvapi-[0-9A-Za-z_-]{20,}|sk-(?:proj|ant|live|test|or-v1)-[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z]{32,}|hf_[0-9A-Za-z]{20,}|xai-[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z_-]{20,}|tvly-[0-9A-Za-z_-]{15,})\b/g,
      "[REDACTED_KEY]"
    )
    .replace(/(Authorization:\s*Bearer\s+)[^\s"'`]+/gi, "$1[REDACTED_TOKEN]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}\b/gi, "$1[REDACTED_TOKEN]")
    .replace(
      /((?:API_KEY|BEARER_TOKEN|SECRET|PASSWORD|TOKEN)\s*[=:]\s*["']?)[^\s"',;]{10,}/gi,
      "$1[REDACTED_SECRET]"
    );
}

/** OWASP ASI06:2026 — Strip ALL XML/HTML tags (including spaced or unclosed tag openers) so untrusted text can NEVER break prompt fences. */
export function stripAllXmlTags(text: string): string {
  return String(text || "")
    .replace(/<\/?\s*[a-z_][a-z0-9_-]*(?:[^>]*>|$)/gi, " ")
    .replace(/[<>]/g, " ");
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
 * removes Arabic tashkeel/diacritics, tatweel, orthographic hamza/taa-marbuta/alef-maqsura variants,
 * and English inner apostrophes (`dont` == `don't`), while KEEPING exact dialectal stems
 * (so Egyptian `ده / مش / اوي / عشان / عايز / يعني` NEVER matches MSA `هذا / ليس / جدا / لكي / اريد / اي`).
 */
function tokenizeWordsForGuard(text: string): string[] {
  const stripped = String(text || "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // Arabic diacritics & tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/(['’])(?=\p{L})/gu, "") // Keep English contractions (`don't` -> `dont`) as single token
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

const ALLOWED_LOCKED_FIELDS = new Set<string>([
  "ar_en.runtime_register",
  "ar_en.voice_summary",
  "ar_en.tone_rhythm",
  "ar_en.lexical_habits",
  "ar_en.directness_logic",
  "ar_en.anti_patterns",
  "en.runtime_register",
  "en.voice_summary",
  "en.tone_rhythm",
  "en.lexical_habits",
  "en.directness_logic",
  "en.anti_patterns",
  "global_anti_patterns",
]);

/** Whitelist ONLY user-editable StyleConfig keys (prevents overwriting internal watermarks/sync status). */
export function sanitizeUserStyleConfigPatch(raw: Record<string, unknown>): Partial<StyleConfig> {
  const out: Partial<StyleConfig> = {};
  if (typeof raw.enabled === "boolean") out.enabled = raw.enabled;
  if (raw.intensity === "subtle" || raw.intensity === "natural") out.intensity = raw.intensity;
  if (typeof raw.autoSyncDaily === "boolean") out.autoSyncDaily = raw.autoSyncDaily;
  if (raw.syncMode === "auto_unlocked" || raw.syncMode === "review_draft") out.syncMode = raw.syncMode;
  if (typeof raw.syncProviderId === "string") out.syncProviderId = raw.syncProviderId.trim().slice(0, 64);
  if (typeof raw.syncModel === "string") out.syncModel = raw.syncModel.trim().slice(0, 128);
  if (raw.channels && typeof raw.channels === "object" && !Array.isArray(raw.channels)) {
    const ch = raw.channels as Record<string, unknown>;
    const nextCh: Partial<StyleChannelsConfig> = {};
    if (typeof ch.pwa === "boolean") nextCh.pwa = ch.pwa;
    if (typeof ch.liveVoice === "boolean") nextCh.liveVoice = ch.liveVoice;
    if (typeof ch.ideHooks === "boolean") nextCh.ideHooks = ch.ideHooks;
    if (typeof ch.mcp === "boolean") nextCh.mcp = ch.mcp;
    if (Object.keys(nextCh).length > 0) {
      out.channels = nextCh as StyleChannelsConfig;
    }
  }
  return out;
}

/** Sanitize & validate `PATCH /api/style/exemplars/:id` fields (blocks secret/XML/empty bypasses!). */
export function sanitizeExemplarPatch(raw: Record<string, unknown>): {
  ok: boolean;
  error?: string;
  fields: {
    ideSafe?: boolean;
    lockedByUser?: boolean;
    archived?: boolean;
    cleanedText?: string;
    genericAiContrast?: string;
  };
} {
  const fields: {
    ideSafe?: boolean;
    lockedByUser?: boolean;
    archived?: boolean;
    cleanedText?: string;
    genericAiContrast?: string;
  } = {};
  if (typeof raw.ideSafe === "boolean") fields.ideSafe = raw.ideSafe;
  if (typeof raw.lockedByUser === "boolean") fields.lockedByUser = raw.lockedByUser;
  if (typeof raw.archived === "boolean") fields.archived = raw.archived;

  if (raw.cleanedText !== undefined) {
    if (typeof raw.cleanedText !== "string") {
      return { ok: false, error: "Field 'cleanedText' must be a string.", fields };
    }
    const clean = stripAllXmlTags(scrubStyleSecrets(raw.cleanedText))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 320);
    if (clean.length < 16) {
      return { ok: false, error: "Field 'cleanedText' must be at least 16 characters after sanitization.", fields };
    }
    fields.cleanedText = clean;
  }

  if (raw.genericAiContrast !== undefined) {
    if (typeof raw.genericAiContrast !== "string") {
      return { ok: false, error: "Field 'genericAiContrast' must be a string.", fields };
    }
    fields.genericAiContrast = stripAllXmlTags(scrubStyleSecrets(raw.genericAiContrast))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180);
  }

  return { ok: true, fields };
}

export function parseBlueprint(rawJson: string): StyleBlueprint {
  const empty = createEmptyBlueprint();
  const cleanStr = (v: unknown, max: number): string =>
    stripAllXmlTags(scrubStyleSecrets(String(v ?? "")))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  try {
    const p = JSON.parse(rawJson) as Partial<StyleBlueprint>;
    const cleanTraits = (t?: Partial<LanguageStyleTraits>): LanguageStyleTraits => ({
      runtime_register: cleanStr(t?.runtime_register, 240),
      voice_summary: cleanStr(t?.voice_summary, 220),
      tone_rhythm: cleanStr(t?.tone_rhythm, 180),
      lexical_habits: Array.isArray(t?.lexical_habits)
        ? t.lexical_habits
            .map((s) => cleanStr(s, 80))
            .filter(Boolean)
            .slice(0, 6)
        : [],
      directness_logic: cleanStr(t?.directness_logic, 180),
      anti_patterns: Array.isArray(t?.anti_patterns)
        ? t.anti_patterns
            .map((s) => cleanStr(s, 110))
            .filter(Boolean)
            .slice(0, 5)
        : [],
    });
    return {
      ar_en: cleanTraits(p?.ar_en),
      en: cleanTraits(p?.en),
      global_anti_patterns: Array.isArray(p?.global_anti_patterns)
        ? p.global_anti_patterns
            .map((s) => cleanStr(s, 110))
            .filter(Boolean)
            .slice(0, 6)
        : [],
      locked_fields: Array.isArray(p?.locked_fields)
        ? Array.from(
            new Set(
              p.locked_fields
                .map((s) => String(s).trim())
                .filter((k) => ALLOWED_LOCKED_FIELDS.has(k))
            )
          )
        : [],
    };
  } catch {
    return empty;
  }
}

/**
 * Deterministic Imperative Register Guard (Anti-3rd-Person MSA Drift):
 * Guarantees `runtime_register` is ALWAYS a direct 2nd-person command to the AI assistant
 * (e.g. "اكتب بلهجة..." / "Write in..."), NEVER passive 3rd-person description about the user
 * (e.g. "يعبر المستخدم..." / "The user writes..."). Blocks auto-sync Cron corruption forever!
 */
const AR_THIRD_PERSON_RE =
  /^(?:يعبر|يعبّر|يتحدث|يتحدّث|يميل|يفضل|يفضّل|يكتب|يستخدم|يتكلم|يتكلّم|أسلوب|لغة|طريقة)\s+(?:المستخدم|الشخص|العميل|المتحدث)/;
// Note: JS `\b` only works on ASCII `[A-Za-z0-9_]` — use Unicode whitespace/punctuation lookahead for Arabic!
const AR_IMPERATIVE_START_RE =
  /^(?:اكتب|أجب|اجب|تحدث|تحدّث|تكلم|تكلّم|رد|ردّ|استخدم|خاطب|ادخل|حافظ|اعتمد|صغ|صُغ|التزم|اشرح|وضّح|وضح)(?=\s|$|[,.:؛،!])/;
const EN_THIRD_PERSON_RE = /^(?:the user|user\b|this user|he |she |they )/i;
const EN_IMPERATIVE_START_RE =
  /^(?:write|reply|respond|speak|use|keep|adopt|start|deliver|communicate|explain|answer|address)\b/i;

export function isValidImperativeRegister(text: string, lang: "ar_en" | "en"): boolean {
  const s = stripAllXmlTags(scrubStyleSecrets(text)).replace(/\s+/g, " ").trim();
  if (s.length < 24) return false;
  if (lang === "ar_en") {
    if (!/[\u0600-\u06FF]/.test(s)) return false;
    if (AR_THIRD_PERSON_RE.test(s)) return false;
    return AR_IMPERATIVE_START_RE.test(s);
  }
  if (EN_THIRD_PERSON_RE.test(s)) return false;
  return EN_IMPERATIVE_START_RE.test(s);
}

/** Merge new auto-extracted blueprint into existing blueprint while strictly respecting `locked_fields` AND the Imperative Guard. */
export function mergeBlueprintsWithLocks(
  current: StyleBlueprint,
  incoming: StyleBlueprint
): StyleBlueprint {
  const locks = new Set(current.locked_fields);
  const pickLang = (lang: "ar_en" | "en"): LanguageStyleTraits => {
    const c = current[lang];
    const n = incoming[lang];
    const nextReg = locks.has(`${lang}.runtime_register`)
      ? c.runtime_register || ""
      : n.runtime_register && isValidImperativeRegister(n.runtime_register, lang)
        ? n.runtime_register
        : c.runtime_register || "";
    return {
      runtime_register: nextReg,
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
/** Clean word-boundary truncation helper — NEVER chops words in half and ALWAYS obeys <= maxChars! */
export function truncateClean(text: string, maxChars: number): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (maxChars <= 1) return clean.slice(0, Math.max(0, maxChars));
  if (clean.length <= maxChars) return clean;
  const budget = maxChars - 1; // Reserve 1 char for "…" so output NEVER exceeds maxChars!
  const slice = clean.slice(0, budget);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > Math.floor(budget * 0.6)) {
    return slice.slice(0, lastSpace).replace(/[,;:\-–—]+$/, "").trim() + "…";
  }
  return slice.trim() + "…";
}

/**
 * Compiler Invariant — Strip any accidentally quoted colloquial opener/vocative triggers
 * from runtime register text so the system prompt NEVER primes cliché bigrams (e.g. "طيب يا سيدي").
 */
const RUNTIME_TRIGGER_QUOTE_RE =
  /["'«»“”]\s*(?:طب|طيب|بص|يا\s*سيدي|يا\s*عمي?|يا\s*باشا|يا\s*راجل|يا\s*ابني|يا\s*معلم)\s*["'«»“”]/gi;
// Note: JS `\b` is ASCII-only — use Unicode lookbehind/lookahead for Arabic vocative phrases!
const RUNTIME_VOCATIVE_RE =
  /(?:^|[\s,.:؛،"'«»“”()\-])(?:يا\s*سيدي|يا\s*عمي?|يا\s*باشا|يا\s*راجل|يا\s*ابني|يا\s*معلم)(?=$|[\s,.:؛،"'«»“”()\-!])/gi;

function sanitizeRuntimeRegisterText(text: string, maxChars: number): string {
  const cleaned = stripAllXmlTags(scrubStyleSecrets(text))
    .replace(RUNTIME_TRIGGER_QUOTE_RE, "")
    .replace(RUNTIME_VOCATIVE_RE, "")
    .replace(/\(\s*[,;/\s-]*\s*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return truncateClean(cleaned, maxChars);
}

const DEFAULT_AR_REGISTER =
  "اكتب بلهجة مصرية عصرية مثقفة ومباشرة مع إبقاء المصطلحات التقنية بالإنجليزية كما هي، وادخل في صلب الإجابة مباشرةً من أول كلمة بدون فصحى جامدة أو مقدمات أو ألقاب.";
const DEFAULT_EN_REGISTER =
  "Write in direct, crisp, natural technical English with zero filler openers or corporate clichés; start straight with the answer.";

/**
 * v2.0 Clean-Signal Register Compiler (`<= maxTotalChars`, affirmative & language-native).
 * Research-backed invariants (arXiv:2603.18507, arXiv:2406.15981, arXiv:2503.22395, arXiv:2512.02841):
 * - NEVER injects `lexical_habits` / `Natural cues` word bags (prevents "طيب يا سيدي" bigram priming)
 * - NEVER injects English negative `Avoid:` deny-lists into Arabic turns (prevents Pink Elephant & cross-lingual loss)
 * - Compiles language-matched affirmative register + evolving tone/logic + user-locked overrides only
 */
export function compileBasePrompt(
  blueprint: StyleBlueprint,
  manualOverridesMd: string,
  lang: "ar_en" | "en" | "bilingual",
  maxTotalChars = 560
): string {
  const lines: string[] = [];
  let used = 0;
  const pushLine = (line: string) => {
    if (!line) return;
    const extra = lines.length > 0 ? line.length + 1 : line.length;
    if (used + extra <= maxTotalChars) {
      lines.push(line);
      used += extra;
    }
  };

  // Prepare compact user-locked manual rules (never overwritten by daily auto-sync)
  const manualLines = stripAllXmlTags(scrubStyleSecrets(manualOverridesMd))
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);
  const keptManual: string[] = [];
  let manualLen = 0;
  for (const item of manualLines) {
    const piece = sanitizeRuntimeRegisterText(item, 115);
    if (!piece) continue;
    if (keptManual.length > 0 && manualLen + piece.length + 3 > 210) break;
    keptManual.push(piece);
    manualLen += piece.length + 3;
  }

  const pickArabicRegister = (): string => {
    const rawReg = sanitizeRuntimeRegisterText(blueprint.ar_en.runtime_register || "", 210);
    if (rawReg && isValidImperativeRegister(rawReg, "ar_en")) return rawReg;
    // Deterministically reject legacy/3rd-person descriptive text (e.g. "يعبر المستخدم...") -> enforce clean imperative!
    if (blueprint.ar_en.voice_summary || blueprint.ar_en.runtime_register) return DEFAULT_AR_REGISTER;
    return "";
  };

  const pickEnglishRegister = (): string => {
    const rawReg = sanitizeRuntimeRegisterText(blueprint.en.runtime_register || "", 180);
    if (rawReg && isValidImperativeRegister(rawReg, "en")) return rawReg;
    if (blueprint.en.voice_summary || blueprint.ar_en.voice_summary) return DEFAULT_EN_REGISTER;
    return "";
  };

  if (lang === "ar_en") {
    const arReg = pickArabicRegister();
    if (arReg) pushLine(`الأسلوب واللغة: ${arReg}`);
    const toneParts = [
      sanitizeRuntimeRegisterText(blueprint.ar_en.tone_rhythm, 95),
      sanitizeRuntimeRegisterText(blueprint.ar_en.directness_logic, 95),
    ].filter(Boolean);
    if (toneParts.length > 0) {
      pushLine(`النبرة وطريقة الشرح: ${toneParts.join(" — ")}`);
    }
    if (keptManual.length > 0) {
      pushLine(`قواعد ثابتة: ${keptManual.join(" | ")}`);
    }
  } else if (lang === "en") {
    const enReg = pickEnglishRegister();
    if (enReg) pushLine(`Register: ${enReg}`);
    const toneParts = [
      sanitizeRuntimeRegisterText(blueprint.en.tone_rhythm, 95),
      sanitizeRuntimeRegisterText(blueprint.en.directness_logic, 95),
    ].filter(Boolean);
    if (toneParts.length > 0) {
      pushLine(`Tone & logic: ${toneParts.join(" — ")}`);
    }
    if (keptManual.length > 0) {
      pushLine(`Locked rules: ${keptManual.join(" | ")}`);
    }
  } else {
    // Bilingual mode (Antigravity / OpenCode / Claude Code / Gemini 4 Live)
    const arReg = pickArabicRegister();
    const enReg = pickEnglishRegister();
    if (arReg) pushLine(`الأسلوب العربي: ${truncateClean(arReg, 195)}`);
    if (enReg) pushLine(`English register: ${truncateClean(enReg, 155)}`);
    if (keptManual.length > 0) {
      pushLine(`Locked rules: ${truncateClean(keptManual.join(" | "), 175)}`);
    }
  }

  return lines.join("\n");
}

/**
 * v2.0 Runtime Style Prompt Builder (<0.5ms CPU, hard <= 950 chars budget — 75% leaner than v1!).
 * Guarantees:
 * - Zero colloquial filler priming (no `Natural cues: طب / طيب`)
 * - Zero spoken user-question few-shot exemplars at runtime (preserves full Markdown bullets & depth!)
 * - Language-native affirmative guidance (Arabic for `ar_en`, English for `en`, compact bilingual for IDE/MCP/Live)
 * - Dedicated `"preview"` channel (zero `<reply>/<facts>` XML leakage)
 * - Coding IDEs (`ide` / `mcp`) ALWAYS deliver compact bilingual register so Arabic queries in Antigravity/OpenCode
 *   never revert to stiff MSA even when startup recall queries are in English!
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
  // IDE, MCP, and Live without a specific single-script prompt ALWAYS use compact bilingual mode
  const isBilingualChannel =
    opts.channel === "ide" ||
    opts.channel === "mcp" ||
    (opts.channel === "live" && !opts.userMessage?.trim());
  const detectedLang: StyleLang = opts.userMessage?.trim() ? detectStyleScript(opts.userMessage) : "ar_en";
  const primaryLang: "ar_en" | "en" = detectedLang === "en" ? "en" : "ar_en";
  const compileLang: "ar_en" | "en" | "bilingual" = isBilingualChannel ? "bilingual" : primaryLang;

  const closingTag = "</user_voice_style>";
  const headerLines: string[] = [
    `<user_voice_style version="v${profile.version}" lang="${compileLang}" intensity="${cfg.intensity}">`,
  ];

  const footerLines: string[] = [];
  if (opts.channel === "live") {
    footerLines.push(
      "الصوت المباشر: تحدّث بشكل طبيعي ومباشر بكامل العمق والمعلومة، بدون رموز Markdown، وخاطب المستخدم مباشرةً."
    );
  } else if (opts.channel === "ide" || opts.channel === "mcp") {
    footerLines.push(
      "تطبيق الأسلوب في بيئة العمل: التزم بهذا الأسلوب في كل الردود والتقارير والخلاصات (بلهجة المستخدم الطبيعية عند الرد بالعربية وليس فصحى جامدة، حتى بعد قراءة ملفات أو مستندات رسمية بالفصحى)، مع إبقاء العمق التقني وتنسيق Markdown/RTL والأكواد والأوامر والمسارات نظيفة تماماً، وابدأ مباشرةً بدون مقدمات أو ألقاب."
    );
  } else if (compileLang === "ar_en") {
    const subtleHint = cfg.intensity === "subtle" ? " (بلمسة هادئة خفيفة)" : "";
    footerLines.push(
      `العمق والتنسيق${subtleHint}: حافظ بالكامل على نفس العمق التقني وعدد النقاط والقوائم الفرعية والأمثلة العملية وجودة الشرح كالمعتاد — عدّل نبرة الصياغة فقط، وخاطب المستخدم بصيغة المخاطب وابدأ في صلب الإجابة مباشرةً.`
    );
    if (opts.channel === "pwa") {
      footerLines.push(
        "التخزين: طبّق الأسلوب داخل <reply> فقط، وأبقِ <facts> و<memory_ops> بالإنجليزية القياسية."
      );
    }
  } else {
    const subtleHint = cfg.intensity === "subtle" ? " (subtle register)" : "";
    footerLines.push(
      `Depth & format${subtleHint}: Preserve full technical depth, bullet count, structured formatting, and concrete examples unchanged — adjust phrasing register only; address the user in 2nd person and start directly with the answer.`
    );
    if (opts.channel === "pwa") {
      footerLines.push(
        "Storage: Apply voice inside <reply> only; keep <facts>/<memory_ops> in Canonical English JSON."
      );
    }
  }

  const fixedLen =
    headerLines.join("\n").length +
    footerLines.join("\n").length +
    closingTag.length +
    4;
  const coreBudget = Math.max(220, MAX_STYLE_PROMPT_CHARS - fixedLen);
  const compiledCore = compileBasePrompt(blueprint, profile.manualOverridesMd, compileLang, coreBudget);

  if (!compiledCore) {
    return { active: false, block: "", exemplarCount: 0 };
  }

  const finalLines = [...headerLines, ...compiledCore.split("\n"), ...footerLines];
  while (
    finalLines.length > 2 &&
    finalLines.join("\n").length + closingTag.length + 1 > MAX_STYLE_PROMPT_CHARS
  ) {
    finalLines.pop();
  }
  const block = `${finalLines.join("\n")}\n${closingTag}`;

  return {
    active: true,
    block,
    version: profile.version,
    lang: primaryLang,
    exemplarCount: 0,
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

const STYLE_EXTRACTOR_SYSTEM_PROMPT = `You are the Lifelong Adaptive Voice & Register Analyst for ŽYREN AI Companion.
Your job is to study authentic human messages over time (many transcribed from raw voice notes without punctuation) and smoothly evolve the user's communication profile as their speech naturally matures across months and decades:
1. A compact, language-partitioned Style Blueprint ("ar_en" for Arabic/dialectal mixed speech, "en" for English):
   - "runtime_register" (MOST IMPORTANT — injected live as a DIRECT 2ND-PERSON IMPERATIVE COMMAND to the AI):
     * For "ar_en": MUST be 1-2 crisp, AFFIRMATIVE 2nd-person imperative sentences IN ARABIC starting with an imperative verb to the AI (e.g. "اكتب بلهجة مصرية عصرية مثقفة ومباشرة مع إبقاء المصطلحات التقنية بالإنجليزية كما هي، وادخل في صلب الإجابة فوراً..."). NEVER write 3rd-person descriptive prose about the user (NEVER start with "يعبر المستخدم" / "يتحدث المستخدم" / "أسلوب المستخدم" — our deterministic Imperative Guard automatically rejects 3rd-person text!).
     * For "en": MUST be 1-2 crisp, AFFIRMATIVE 2nd-person imperative sentences IN ENGLISH starting with an imperative verb (e.g. "Write in...", "Reply in..."). NEVER write 3rd-person ("The user writes...").
     * STRICT ANTI-CARICATURE RULE: NEVER list or quote colloquial filler/opener words or vocatives inside "runtime_register", "voice_summary", or "tone_rhythm" (never put catchphrase lists there — describe the register and communication style cleanly!).
     * LONGITUDINAL EVOLUTION RULE: Compare new samples against the existing blueprint; evolve "runtime_register", "tone_rhythm", and "directness_logic" smoothly when genuine shifts recur across multiple samples over time, without overreacting to a single off-day message.
2. Longitudinal Voice-Cleaned Exemplars (stored in D1 + Git Vault as auditable evidence of how the user speaks over time — never dumped raw into assistant formatting):
   - CRITICAL VOICE-CLEANING RULE (ZERO DIALECT ERASURE):
     You may ONLY insert minimal punctuation (periods, commas, question marks) and remove exact consecutive stutter duplicates.
     NEVER translate or upgrade dialectal Arabic words into Modern Standard Arabic (MSA)! Keep EVERY authentic dialectal word verbatim. Any word-swapping MSA rewrite will be automatically rejected by our deterministic guard.
   - Pair each accepted exemplar with a short "generic_ai_contrast" for human review.
   - Mark "ide_safe": true ONLY for clean technical/reasoning samples (false for personal/private/emotional snippets).
   - Return at most 6 highest-signal exemplars so the JSON response remains compact and never truncates.
   - List indices of low-signal, noisy, or non-user samples in "rejected_indices" instead of failing the batch.

OUTPUT STRICT JSON ONLY (no prose outside JSON):
{
  "blueprint": {
    "ar_en": {
      "runtime_register": "1-2 direct 2ND-PERSON IMPERATIVE sentences IN ARABIC commanding the AI how to write (MUST start with اكتب / تحدث / استخدم / رد — NEVER يعبر المستخدم! ZERO quoted filler words!)",
      "voice_summary": "1-2 crisp sentences describing how the user sounds in Arabic + English tech mix",
      "tone_rhythm": "1 concise Arabic phrase describing pace, warmth, and directness (no filler words)",
      "lexical_habits": ["3-5 authentic phrasing observations for archive/analytics only"],
      "directness_logic": "1 concise Arabic phrase describing how the user reasons or evaluates trade-offs",
      "anti_patterns": ["3-4 generic AI habits to note for archive"]
    },
    "en": {
      "runtime_register": "1-2 direct 2ND-PERSON IMPERATIVE sentences IN ENGLISH commanding the AI how to write (MUST start with Write / Reply / Use — NEVER The user writes!)",
      "voice_summary": "1-2 crisp sentences describing how the user sounds in English",
      "tone_rhythm": "Sentence length, pace, energy",
      "lexical_habits": ["3-5 authentic English phrasing observations for archive/analytics only"],
      "directness_logic": "Reasoning style in English",
      "anti_patterns": ["3-4 generic AI habits to note for archive"]
    },
    "global_anti_patterns": ["3-4 cross-language AI slop habits to note for archive"]
  },
  "exemplars": [
    {
      "sample_index": 0,
      "lang": "ar_en",
      "cleaned_text": "Exact user words with minimal punctuation added only",
      "generic_ai_contrast": "Stiff generic AI equivalent",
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
  // Resolve (providerId, model) as ATOMIC PAIRS per tier — NEVER mix Provider A with Model B!
  let providerId = "";
  let model = "";
  let explicitlySelected = false;

  if (opts.providerId?.trim()) {
    providerId = opts.providerId.trim();
    model = opts.model?.trim() || "";
    explicitlySelected = true;
  } else if (styleCfg.syncProviderId?.trim()) {
    providerId = styleCfg.syncProviderId.trim();
    model = styleCfg.syncModel?.trim() || "";
    explicitlySelected = true;
  } else if (opts.userActiveProviderId?.trim()) {
    providerId = opts.userActiveProviderId.trim();
    model = opts.userActiveModel?.trim() || "";
  }

  if (!providerId) return null;
  // Never silently burn Cloudflare Workers AI 10k Neurons/day Free tier unless user EXPLICITLY selected it!
  if ((providerId === "workers_ai" || providerId === "cloudflare_ai") && !explicitlySelected) {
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

  if (opts.isCron && opts.mode === "daily" && !styleCfg.autoSyncDaily) {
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
    intakeId?: string;
    episodeTs?: string;
  }

  const episodeSamples: CandidateSample[] = [];
  const intakeSamples: CandidateSample[] = [];
  let scannedEpisodeCount = 0;
  let maxScannedEpisodeTs = styleCfg.lastEpisodeWatermark;

  if (opts.mode === "manual_seed") {
    for (const raw of (opts.seedSamples ?? []).slice(0, 20)) {
      const verdict = isAuthenticHumanSpeech(raw);
      if (!verdict.ok) continue;
      episodeSamples.push({
        raw: verdict.cleaned,
        lang: detectStyleScript(verdict.cleaned),
        channel: "manual_seed",
        ts: nowIso,
      });
    }
  } else if (opts.mode === "bootstrap") {
    const [recentEpsDesc, pendingIntake] = await Promise.all([
      store.listUserStyleEpisodes({ order: "desc", limit: 60 }),
      store.listPendingStyleIntake(10),
    ]);
    scannedEpisodeCount = recentEpsDesc.length;
    if (recentEpsDesc[0]?.ts && recentEpsDesc[0].ts > maxScannedEpisodeTs) {
      maxScannedEpisodeTs = recentEpsDesc[0].ts;
    }
    // Collect the 18 NEWEST authentic episodes FIRST, then reverse to chronological order for the LLM!
    for (const ep of recentEpsDesc) {
      const verdict = isAuthenticHumanSpeech(ep.content);
      if (!verdict.ok) continue;
      episodeSamples.push({
        raw: verdict.cleaned,
        lang: detectStyleScript(verdict.cleaned),
        channel: ep.channel === "voice" ? "voice" : "pwa",
        ts: ep.ts,
        episodeTs: ep.ts,
      });
      if (episodeSamples.length >= 18) break;
    }
    episodeSamples.reverse();
    for (const item of pendingIntake.slice(0, 6)) {
      intakeSamples.push({
        raw: item.text,
        lang: item.lang,
        channel: "ide",
        ts: item.createdAt,
        intakeId: item.id,
      });
    }
  } else {
    // Daily incremental pass — reserve fair slots (up to 18 episodes + up to 6 IDE intake items)
    const [newEps, pendingIntake] = await Promise.all([
      store.listUserStyleEpisodes({
        sinceTs: styleCfg.lastEpisodeWatermark,
        order: "asc",
        limit: 30,
      }),
      store.listPendingStyleIntake(10),
    ]);
    scannedEpisodeCount = newEps.length;
    for (const ep of newEps) {
      if (ep.ts > maxScannedEpisodeTs) maxScannedEpisodeTs = ep.ts;
      const verdict = isAuthenticHumanSpeech(ep.content);
      if (!verdict.ok) continue;
      episodeSamples.push({
        raw: verdict.cleaned,
        lang: detectStyleScript(verdict.cleaned),
        channel: ep.channel === "voice" ? "voice" : "pwa",
        ts: ep.ts,
        episodeTs: ep.ts,
      });
    }
    for (const item of pendingIntake.slice(0, 6)) {
      intakeSamples.push({
        raw: item.text,
        lang: item.lang,
        channel: "ide",
        ts: item.createdAt,
        intakeId: item.id,
      });
    }
  }

  // Merge with reserved IDE budget so overflow episodes NEVER silently starve `style_intake`!
  const reservedIntake = intakeSamples.slice(0, 6);
  const maxEpisodes = Math.max(1, 24 - reservedIntake.length);
  const candidatePool: CandidateSample[] = [
    ...episodeSamples.slice(0, maxEpisodes),
    ...reservedIntake,
  ];
  const minRequired = opts.mode === "manual_seed" ? 1 : opts.mode === "bootstrap" ? 2 : 3;

  if (candidatePool.length < minRequired) {
    // Watermark Deadlock Prevention: ONLY advance on pure-noise full batches OR >48h when 0 genuine samples exist!
    const lastSyncAgeMs = styleCfg.lastSyncAt ? Date.parse(nowIso) - Date.parse(styleCfg.lastSyncAt) : Infinity;
    const isPureNoiseBatch =
      opts.mode === "daily" &&
      maxScannedEpisodeTs > styleCfg.lastEpisodeWatermark &&
      (scannedEpisodeCount >= 30 || (candidatePool.length === 0 && lastSyncAgeMs > 48 * 3_600_000));

    if (isPureNoiseBatch) {
      await saveStyleConfig(
        store,
        {
          lastEpisodeWatermark: maxScannedEpisodeTs,
          lastSyncAt: nowIso,
          lastSyncStatus: "skipped_noise_advanced_watermark",
        },
        nowIso
      );
    }
    return {
      ok: true,
      status: "skipped",
      reason: `insufficient_samples_${candidatePool.length}_of_${minRequired}`,
      samplesAnalyzed: candidatePool.length,
      exemplarsAccepted: 0,
      exemplarsRejectedByGuard: 0,
    };
  }

  const activeProfile = await store.getActiveStyleProfile();
  const currentBlueprint = activeProfile
    ? parseBlueprint(activeProfile.blueprintJson)
    : createEmptyBlueprint();

  // Build prompt dynamically within 12,000-char cap so NO sample is ever chopped mid-sentence!
  const headerPart = [
    activeProfile
      ? `Existing Active Style Blueprint (v${activeProfile.version}, preserve strength and evolve gently):\n${activeProfile.blueprintJson}`
      : "Existing Active Style Blueprint: (none yet — cold-start creation)",
    "",
    "New Authentic User Samples (index: [lang|channel] text):",
  ].join("\n");

  const selectedSamples: CandidateSample[] = [];
  const sampleLines: string[] = [];
  let promptLen = headerPart.length + 2;
  for (const cand of candidatePool) {
    const line = `${selectedSamples.length}: [${cand.lang}|${cand.channel}] ${cand.raw}`;
    if (selectedSamples.length > 0 && promptLen + line.length + 1 > 11800) break;
    selectedSamples.push(cand);
    sampleLines.push(line);
    promptLen += line.length + 1;
  }

  let completion;
  try {
    // Interactive HTTP requests have unlimited wall-clock I/O time (75s); background Cron respects CF's 30s waitUntil cap (24s).
    // Disable heavy reasoning (`thinkingLevel: "off"`) & use 3600 maxTokens so Arabic JSON never truncates!
    completion = await chatProvider.complete(
      [
        { role: "system", content: STYLE_EXTRACTOR_SYSTEM_PROMPT },
        { role: "user", content: `${headerPart}\n${sampleLines.join("\n")}` },
      ],
      {
        providerId: chosenModel.providerId,
        model: chosenModel.model || undefined,
        thinkingLevel: "off",
        strictProvider: true,
        temperature: 0.2,
        maxTokens: 3600,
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

  // Decide status BEFORE upserting exemplars so unapproved draft exemplars NEVER leak into live prompts!
  const shouldActivateNow =
    opts.mode === "bootstrap" ||
    opts.mode === "manual_seed" ||
    styleCfg.syncMode === "auto_unlocked";

  const profileId = generateUlid();

  let exemplarsRejectedByGuard = 0;
  const exemplarsToUpsert: StyleExemplarRecord[] = [];
  const touchedLangs = new Set<StyleLang>();

  for (const ex of (parsed.exemplars ?? []).slice(0, 8)) {
    const idx = Number(ex.sample_index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= selectedSamples.length) continue;
    if (rejectedSet.has(idx)) continue;

    const orig = selectedSamples[idx];
    const cleanedText = stripAllXmlTags(scrubStyleSecrets(String(ex.cleaned_text ?? "")))
      .replace(/\s+/g, " ")
      .trim();
    if (cleanedText.length < 20) continue;

    // HARD DIALECT GUARD: Reject any sneaky MSA word-swapping rewrite!
    const guard = verifyLexicalPreservation(orig.raw, cleanedText);
    if (!guard.ok) {
      exemplarsRejectedByGuard++;
      continue;
    }

    const contrast = stripAllXmlTags(scrubStyleSecrets(String(ex.generic_ai_contrast ?? "")))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180);
    const lang: StyleLang =
      ex.lang === "ar_en" || ex.lang === "en" ? ex.lang : detectStyleScript(cleanedText);
    const originHash = await sha256Hex(orig.raw.toLowerCase());
    const score = Number.isFinite(Number(ex.score))
      ? Math.max(0.1, Math.min(1, Number(ex.score)))
      : 0.85;

    touchedLangs.add(lang);
    exemplarsToUpsert.push({
      id: generateUlid(),
      originHash,
      lang,
      sourceChannel: orig.channel,
      cleanedText: cleanedText.slice(0, 320),
      genericAiContrast: contrast,
      ideSafe: ex.ide_safe ? 1 : 0,
      lockedByUser: 0,
      score,
      // Keep draft exemplars archived & linked to `draftProfileId` until approved (Zero-Leakage!)
      archived: shouldActivateNow ? 0 : 1,
      archivedAt: shouldActivateNow ? null : nowIso,
      draftProfileId: shouldActivateNow ? null : profileId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const { insertedCount: exemplarsAccepted } = await store.upsertStyleExemplarBatch(exemplarsToUpsert);

  // Enforce MAX_EXEMPLARS_PER_LANG via Zero-Delete auto-archival of lowest-scoring unlocked exemplars
  if (shouldActivateNow && exemplarsAccepted > 0) {
    for (const l of touchedLangs) {
      await store.pruneExcessStyleExemplars(l, MAX_EXEMPLARS_PER_LANG, nowIso);
    }
  }

  const basePrompt = compileBasePrompt(mergedBlueprint, manualOverridesMd, "bilingual");
  const newProfile: StyleProfileRecord = {
    id: profileId,
    version: 0, // Assigned atomically in SQL (`COALESCE(MAX(version), 0) + 1`)!
    status: "draft",
    blueprintJson: JSON.stringify(mergedBlueprint),
    manualOverridesMd,
    basePrompt,
    sourceSampleCount:
      opts.mode === "bootstrap"
        ? selectedSamples.length
        : (activeProfile?.sourceSampleCount ?? 0) + selectedSamples.length,
    createdBy: opts.mode === "daily" ? "auto_sync" : "bootstrap",
    createdAt: nowIso,
    updatedAt: nowIso,
    archived: 0,
    archivedAt: null,
  };

  const { version: actualVersion } = await store.insertStyleProfile(newProfile);
  let finalProfile: StyleProfileRecord = { ...newProfile, version: actualVersion };
  if (shouldActivateNow) {
    const activated = await store.activateStyleProfile(profileId, nowIso);
    if (activated) finalProfile = activated;
  }

  // ONLY mark intake rows actually included in `selectedSamples` as consumed!
  const consumedIds = selectedSamples
    .map((s) => s.intakeId)
    .filter((id): id is string => Boolean(id));
  if (consumedIds.length > 0) {
    await store.markStyleIntakeConsumed(consumedIds, nowIso);
  }

  // ONLY advance watermark to the newest episode ACTUALLY processed (or maxScanned if all fit)!
  const processedEpTs = selectedSamples
    .map((s) => s.episodeTs)
    .filter((ts): ts is string => Boolean(ts))
    .sort()
    .pop();
  const allEpisodesProcessed =
    episodeSamples.length <= maxEpisodes &&
    selectedSamples.filter((s) => Boolean(s.episodeTs)).length === episodeSamples.length;
  const candidateWatermark = allEpisodesProcessed
    ? maxScannedEpisodeTs
    : (processedEpTs ?? styleCfg.lastEpisodeWatermark);
  const nextWatermark =
    candidateWatermark > styleCfg.lastEpisodeWatermark
      ? candidateWatermark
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
      lastSyncStatus: shouldActivateNow ? `activated_v${actualVersion}` : `draft_v${actualVersion}`,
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

  const id = generateUlid();
  const record: StyleProfileRecord = {
    id,
    version: 0, // Assigned atomically in SQL!
    status: "draft",
    blueprintJson: JSON.stringify(nextBp),
    manualOverridesMd: nextManual,
    basePrompt: compileBasePrompt(nextBp, nextManual, "bilingual"),
    sourceSampleCount: active?.sourceSampleCount ?? 0,
    createdBy: "user_edit",
    createdAt: nowIso,
    updatedAt: nowIso,
    archived: 0,
    archivedAt: null,
  };
  const { version } = await store.insertStyleProfile(record);
  const activated = await store.activateStyleProfile(id, nowIso);
  return activated ?? { ...record, version };
}

/** 1-click "Too much / Off-voice" feedback button: prepends a sanitized anti-pattern to `manual_overrides_md` (newest first!). */
export async function appendOffVoiceFeedback(
  store: MemoryStore,
  feedback: string,
  nowIso = new Date().toISOString()
): Promise<StyleProfileRecord> {
  const cleanRule = stripAllXmlTags(scrubStyleSecrets(feedback))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
  if (cleanRule.length < 4) {
    throw new Error("Feedback must contain at least 4 readable characters after sanitization.");
  }
  const active = await store.getActiveStyleProfile();
  const existingManual = (active?.manualOverridesMd ?? "").trim();
  if (active && existingManual.toLowerCase().includes(cleanRule.toLowerCase())) {
    return active; // Avoid creating redundant duplicate profile versions!
  }
  const bullet = `- Avoid: ${cleanRule}`;
  const combined = existingManual ? `${bullet}\n${existingManual}` : bullet;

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
        maxTokens: 2048,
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
        maxTokens: 2048,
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
    `- Runtime Register: ${bp.ar_en.runtime_register || "(auto-default)"}`,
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
    stripAllXmlTags(scrubStyleSecrets(profile.manualOverridesMd)).trim() || "(none)",
    "",
    "## Verified Voice-Cleaned Exemplars (Scrubbed)",
    ...(exemplars.length > 0
      ? exemplars.slice(0, 24).map((e) => {
          const safeClean = stripAllXmlTags(scrubStyleSecrets(e.cleanedText)).trim();
          const safeContrast = stripAllXmlTags(scrubStyleSecrets(e.genericAiContrast)).trim();
          return (
            `- [${e.lang} | ${e.sourceChannel}${e.ideSafe ? " | ide_safe" : ""}${e.lockedByUser ? " | locked" : ""}] "${safeClean}"` +
            (safeContrast ? ` (Avoid generic AI: "${safeContrast}")` : "")
          );
        })
      : ["- (none)"]),
  ];
  return lines.join("\n").trim() + "\n";
}
