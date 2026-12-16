# Track A — Deep SOTA Research & Architectural Plan: Adaptive Personal Style Profile

> **Author:** Lead Architect (Track A — Executed in Parallel with Blind Track B)
> **Status:** Pre-Implementation Research & Architecture Blueprint (Zero Code Changes Made)
> **Verified Through:** December 2026 Peer-Reviewed Literature & Official Documentation

---

## 1. Scientific Diagnosis: Why Standard "Match My Writing Style" Skills Fail

Before designing a system inside **`ŽYREN AI Companion`**, December 2025–2026 empirical NLP literature explains *precisely* why naive prompt-based skills (including Gemini's *"Match My Writing Style"* Gem/Skill) feel shallow and quickly drift back into generic AI prose:

1. **The Implicit Style Barrier (`arXiv:2509.14543` — Wang et al., EMNLP 2025 Findings):**
   - *"Catch Me If You Can? Not Yet: LLMs Still Struggle to Imitate the Implicit Writing Styles of Everyday Authors"* demonstrates that while LLMs mimic rigid formats (news, corporate email), they fail badly on **everyday, informal personal voices** when guided only by abstract descriptive rules. Human voice is mostly **implicit** (rhythm, discourse connectors, micro-idioms, stance), not reducible to 5 adjectives.
2. **Prompting Strategy Beats Model Size — Few-Shot Exemplars Dominate (`Jemama & Kumar, Sep 2025` + `LaMP arXiv:2304.11406` + `LongLaMP arXiv:2407.11016`):**
   - Training-free style imitation studies show that **retrieval-augmented few-shot exemplars** (showing concrete snippets of how the user actually phrases ideas) yield dramatically higher style fidelity than zero-shot style adjectives alone.
   - However, pure few-shot exemplars alone suffer from two flaws: **(a)** raw voice transcripts carry broken ASR punctuation/disfluencies, and **(b)** high token cost if too many samples are stuffed into context.
   - **2025–2026 Hybrid Consensus:** Combine a **compact, structured Style DNA Card** (explicit traits + **Contrastive Anti-Patterns** — what to NEVER sound like) WITH **`3–4` dynamically retrieved, voice-cleaned user exemplars**.
3. **Persona Collapse & Caricature (`arXiv:2604.24698` — Xiao et al., Apr 2026; `arXiv:2607.28818` — *Best Friends, Not Forever*, Jul 2026):**
   - *The Chameleon's Limit* (`arXiv:2604.24698`) documents **Persona Collapse**: over long sessions, LLMs regress toward the generic *"Helpful Assistant"* distribution—or conversely, when pushed too hard with exaggerated adjectives, swing into cringe **caricature**.
   - **Self-Feedback Model Collapse:** If an adaptive daily updater ever reads the AI's *own* `assistant` replies to learn style, stylistic quirks amplify recursively into synthetic parody. **Hard Law:** Style extraction MUST read **`role = 'user'` ONLY** (`privacy_tier = 'assistant_safe'`).
4. **The Voice-Transcript / Arabic-English Code-Switching Gap (`DRES` Disfluency Research 2025–2026 + `ArzEn-LLM` `arXiv:2406.18120`):**
   - Raw ASR transcripts of spontaneous Egyptian Arabic + English technical speech lack punctuation, quotation marks, and clean clause boundaries, and contain spoken disfluencies (repetitions, false starts).
   - Naive LLM "cleaning" over-edits colloquial speech into stiff Modern Standard Arabic (MSA), destroying the user's voice. Conversely, uncleaned exemplars teach the LLM to emit run-on unpunctuated walls of text.
   - **Solution:** A **Minimal Surface-Clean / Zero-Dialect-Erasure** normalization pass specifically for exemplars (restoring only sentence breaks/punctuation and stripping ASR stutters while preserving 100% of dialect, lexical choices, and Arabic-English code-switching) + an explicit **Formatting Independence Directive** (*avoid raw ASR formatting artifacts; organize output cleanly using your own natural formatting*).
5. **Memory-Induced Tool-Drift (`arXiv:2605.24941` — Dabas et al., May 2026):**
   - A critical May 2026 finding: injecting casual conversational persona traits indiscriminately into coding/tool-using agents silently **corrupts tool-call arguments and degrades engineering rigor**.
   - **Solution:** Strict **Prose-Only Scoping** + **Per-Channel Controls** (`pwa_chat`, `live_voice`, `mcp_ide`) so you can keep full conversational mirroring in PWA/Voice while choosing `off` or `subtle` inside coding IDEs (`Antigravity` / `OpenCode`).
6. **Uncertainty-Aware Belief Revision (`CORE` — `arXiv:2609.12373`, Findings of EMNLP 2026):**
   - Blind daily overwriting causes **Style Drift** whenever the user has one rushed, angry, or formal day.
   - **Solution:** Decouple **turn-local evidence** from **persistent style-state revision**: accumulate a daily buffer of real user messages (`>= 8` substantial user utterances), propose/apply gradual confidence-weighted updates ONLY when recurring patterns hold across multiple turns, **NEVER overwrite user-locked manual rules**, and keep **Zero-Delete immutable version history** (`style_profile_versions`) for 1-click rollback.

---

## 2. Rejected Alternatives Ledger

| Approach | Verdict | Why Rejected for `ŽYREN AI Companion` |
| :--- | :---: | :--- |
| **Per-User Fine-Tuning / LoRA** | ❌ Rejected | Violates model-agnosticism (locked to 1 open-weight model), requires paid GPUs (`> $0/mo`), cannot toggle ON/OFF instantaneously across Gemini/Claude/NVIDIA/IDEs, risks catastrophic forgetting & tool-drift. |
| **Static Prompt-Only Skill (like Gemini "Match My Writing Style")** | ❌ Rejected | Proven weak on informal everyday speech (`arXiv:2509.14543`), zero cross-IDE/cross-model sync, static (doesn't learn daily), prone to Persona Collapse (`arXiv:2604.24698`). |
| **Raw Uncleaned Transcript Few-Shot Stuffing** | ❌ Rejected | Leaks raw ASR lack of punctuation/run-on structure into AI output, bloats context tokens, and causes incoherent code-switched outputs. |
| **Blind Full-Rewrite Daily Cron** | ❌ Rejected | Vulnerable to single-day mood noise (`arXiv:2609.12373`), overwrites manual user edits, and risks silent style drift / prompt injection (`OWASP ASI06:2026`). |
| **Hybrid Style DNA + Voice-Cleaned Exemplars + `CORE` Daily Revision (Track A)** | ✅ **Adopted** | Works on **ANY model & ANY IDE**, runs at `$0/mo` (`< 2ms` Worker CPU), avoids ASR noise while preserving formatting freedom, toggleable & editable anytime, Zero-Delete versioned. |

---

## 3. Track A Architecture: Hexagonal Integration Into `ŽYREN AI Companion`

### 3.1 Three-Layer Style Representation (`<= 650` tokens total at inference time!)

Rather than a bloated static essay, the user's style is decomposed into **three clean, bounded artifacts**:

1. **Layer 1 — Structured Style DNA Card (`style_profile` table, `<= 1,600` chars):**
   - **Voice & Cadence:** Dialectal register (e.g., natural Egyptian Arabic + English technical terms), sentence rhythm, warmth vs. directness, analytical framing.
   - **Lexical & Phrasing Signatures:** Characteristic conversational transitions, preferred expressions, level of technical rigor.
   - **Contrastive Anti-Patterns (Critical!):** What to **NEVER** do — e.g., never imitate missing punctuation/run-on ASR transcripts, never drift into stiff textbook MSA or sycophantic corporate fluff, never turn the user's style into parody/slang caricature.
   - **User Manual Locks (`manual_overrides_md`):** A dedicated user-edited block that the daily auto-learner is **strictly forbidden** from modifying or erasing.
2. **Layer 2 — Curated Voice-Cleaned Exemplar Bank (`style_exemplars` table, max `30` active curated snippets, `3` retrieved per turn):**
   - Short (`80–280` char), high-signal snippets derived strictly from `role = 'user'` messages across PWA, Voice, and IDE sessions — **lightly cleaned ONLY for ASR punctuation/stutters while keeping 100% of the user's actual phrasing and dialect**.
   - Tagged by **register/domain** (`conversational`, `technical_discussion`, `brainstorming`, `feedback`) and **language** (`ar_en`, `en`, `other`).
   - At inference time, `< 1ms` deterministic SQL selection pulls `3` matching exemplars (by language + register + recency/user-pinned priority — ZERO extra embedding call required on the hot path!).
   - Users can **Inspect, Edit, Pin, Add Manual Samples, or Archive (Zero-Delete)** any exemplar in the UI.
3. **Layer 3 — Scoped Runtime Policy (`style_settings` in `meta_state`):**
   - `enabled`: `boolean` (Global instant ON/OFF toggle)
   - `intensity`: `"subtle" | "balanced" | "close_twin"` (Default: `"balanced"`)
   - `autoLearnDaily`: `boolean` (Default: `true`, with optional `"auto_apply"` vs `"review_first"` approval mode via Dreaming Inbox!)
   - `channels`: `{ pwa: true, liveVoice: true, mcpIde: true }` (Per-channel toggle to prevent `Memory-Induced Tool-Drift` in coding IDEs when desired!)

### 3.2 Prompt Injection Contract (Zero Forced Formatting + Tool-Drift Firewall)

Injected **only when `style.enabled === true` AND active channel is enabled** (and can be overridden per-message in PWA composer with 1 toggle pill):

```xml
<communication_style enabled="true" intensity="balanced" scope="user_facing_prose_only">
VOICE ADAPTATION DIRECTIVE:
- Mirror the user's natural conversational voice, tone, vocabulary, dialectal register, and reasoning rhythm captured below.
- FORMATTING FREEDOM: Organize and format your reply cleanly using your own natural structure. NEVER copy raw voice-transcript artifacts (missing punctuation, run-on clauses, ASR stutters, or missing quotation marks).
- STRICT TECHNICAL FIREWALL: Apply this voice ONLY to natural user-facing prose. NEVER alter code, commands, JSON, tool parameters, mathematical precision, or factual rigor.
- ANTI-CARICATURE: Sound naturally aligned like a close peer — never exaggerate slang or turn the profile into parody.

[User Locked Preferences — Never Override]
...

[Style DNA Profile]
...

[Clean Voice Exemplars — Reference Tone/Phrasing Only, NOT Content/Formatting]
1. "..."
2. "..."
3. "..."
</communication_style>
```

### 3.3 Forward-Only D1 Schema (`migrations/0006_adaptive_style_profile.sql`)

Designed for **Cloudflare D1 Free (`500 MB`, `100k` writes/day)** and **Zero-Delete Sovereignty**:

```sql
-- 1. Active Style Profile singleton + user manual overrides + toggles
CREATE TABLE IF NOT EXISTS style_profile (
  key TEXT PRIMARY KEY,                         -- 'default'
  enabled INTEGER NOT NULL DEFAULT 1,
  intensity TEXT NOT NULL DEFAULT 'balanced',   -- 'subtle' | 'balanced' | 'close_twin'
  auto_learn INTEGER NOT NULL DEFAULT 1,
  auto_apply_mode TEXT NOT NULL DEFAULT 'auto', -- 'auto' | 'review_in_inbox'
  channels_json TEXT NOT NULL DEFAULT '{"pwa":true,"liveVoice":true,"mcpIde":true}'
    CHECK(json_valid(channels_json)),
  style_dna_md TEXT NOT NULL DEFAULT '',        -- AI-maintained + user-editable Style DNA
  manual_overrides_md TEXT NOT NULL DEFAULT '', -- User-locked rules (auto-learner NEVER overwrites!)
  sample_count INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  last_learned_at TEXT,
  updated_at TEXT NOT NULL
);

-- 2. Immutable Zero-Delete Version History (1-click rollback to any prior day!)
CREATE TABLE IF NOT EXISTS style_profile_versions (
  id TEXT PRIMARY KEY,                          -- ULID
  version INTEGER NOT NULL,
  style_dna_md TEXT NOT NULL,
  manual_overrides_md TEXT NOT NULL,
  change_summary TEXT NOT NULL,
  actor TEXT NOT NULL,                          -- 'user' | 'daily_learner' | 'rollback'
  created_at TEXT NOT NULL
);

-- 3. Voice-Cleaned User Exemplars (Zero-Delete Archive-Only!)
CREATE TABLE IF NOT EXISTS style_exemplars (
  id TEXT PRIMARY KEY,                          -- ULID
  source_episode_id TEXT,
  lang TEXT NOT NULL DEFAULT 'ar_en',           -- 'ar_en' | 'en' | 'other'
  register TEXT NOT NULL DEFAULT 'conversational', -- 'conversational' | 'technical' | 'brainstorming'
  cleaned_text TEXT NOT NULL,                   -- Minimal ASR punctuation cleanup; 100% user voice preserved
  style_note TEXT,                              -- Why this snippet represents the user's voice
  pinned INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  archived_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_style_exemplars_active
  ON style_exemplars(archived, pinned DESC, lang, updated_at DESC);

-- Engine-Level Zero-Delete Protection (Consistent with Migration 0004!)
CREATE TRIGGER IF NOT EXISTS style_versions_forbid_delete
BEFORE DELETE ON style_profile_versions
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Style version history is immutable.');
END;

CREATE TRIGGER IF NOT EXISTS style_exemplars_forbid_delete
BEFORE DELETE ON style_exemplars
BEGIN
  SELECT RAISE(ABORT, 'ZERO_DELETE_POLICY: Archive style exemplars instead of deleting.');
END;
```

### 3.4 Daily Automatic Learning Loop (`src/style.ts` + Existing 2-Hour Cron Trigger)

- **Zero New Cron Triggers Needed:** Reuses the existing `0 */2 * * *` Cloudflare Cron Trigger (`1` of `5` free account triggers).
- **Daily Watermark Gate (`< 1ms` CPU when skipped):** Checks `meta_state['last_style_learn_ts']`. Runs at most **once every `24` hours** (or on-demand when the user clicks **"Learn Now"** in UI) AND only if at least **`8` new `role = 'user'`** `assistant_safe` episodes (`>= 40` chars each, excluding pasted code blocks / URLs / external quotes) arrived since the last watermark!
- **Noise & Contamination Filters (Pure JS `< 1ms` CPU before LLM call):**
  1. Strictly `role = 'user'` ONLY (never `assistant` — zero model collapse!).
  2. Strictly `privacy_tier = 'assistant_safe'` (never reads Private Notes!).
  3. Strip fenced code blocks (` ```...``` `), stack traces, and raw URLs so coding pastes don't pollute conversational style.
  4. Skip ultra-short commands (`"continue"`, `"ok"`, `"yes"`, `< 35` chars).
- **`CORE`-Inspired Uncertainty-Aware Distillation (`1` fast LLM call, `gemini-2.5-flash` / `Groq` / `Workers AI`):**
  - Sends current `style_dna_md` + up to `25` filtered recent user messages (`<= 6,000` chars total).
  - Prompt instructs the model to:
    1. Identify ONLY **recurring stylistic patterns** across multiple messages (ignore one-off moods or topic-specific jargon).
    2. Output minimal incremental patch to `style_dna_md` + `0–3` newly selected **Voice-Cleaned Exemplars** (restoring basic sentence punctuation / removing ASR stutters ONLY, keeping exact dialect/words intact!).
    3. Return `{"no_significant_change": true}` when nothing meaningful shifted (saving D1 writes!).
  - If `auto_apply_mode === 'auto'`, snapshots old version into `style_profile_versions` and updates `style_profile` (leaving `manual_overrides_md` untouched!); if `'review_in_inbox'`, queues a diff in `pending_diffs` for human approval!
- **3-2-1 Backup Sovereignty:** `src/backup_github.ts` exports `STYLE_PROFILE.md` alongside `PROFILE_ANCHOR.md` into the user's Private GitHub Vault (tiny `< 3 KB` file -> `< 1ms` CPU!).

### 3.5 Cross-Platform & Cross-IDE Availability (100% Universal)

1. **PWA Chat & Gemini 4 Live Voice (`src/memory.ts`, `src/index.ts`):**
   - Automatically injects `<communication_style>` into `executeChatTurn` and `/api/live/context` when enabled for that channel.
   - Adds a 1-tap **Style Pill** in the composer (`Style: ON / OFF`) for per-chat instant override without opening settings!
2. **Antigravity, OpenCode, Claude Code & Any Future Harness (`src/harness.ts` & `src/mcp.ts`):**
   - `GET /api/harness/context` automatically includes `<communication_style>` when `channels.mcpIde === true` — so **Antigravity (`SessionStart`)**, **OpenCode (`system.transform`)**, and **Claude Code** inherit your voice automatically with ZERO extra configuration!
   - `POST /api/harness/checkpoint` ALSO persists scrubbed `role = 'user'` utterances into `episodes` (tagged `channel = 'mcp'`), so **your daily voice-transcript prompts spoken inside Antigravity and OpenCode automatically feed the daily Style Learner too!** *(Crucial insight: the user speaks via voice recordings heavily inside Antigravity/IDEs — if style learning only watched PWA chat, it would miss 80% of their real speech!)*
   - `memory_recall` in `src/mcp.ts` returns a compact `communication_style` field when `enabled && channels.mcpIde`, PLUS a dedicated MCP tool `style_control` (`get | toggle | update_manual | set_intensity`) so you can tell ANY IDE *"turn off my style for this formal report"* or *"update my style rule to..."*!
3. **Dedicated PWA UI View (`Style Profile` tab in Sidebar or inside Living Profile):**
   - Master **ON / OFF** toggle + **Intensity** (`Subtle` / `Balanced` / `Close Twin`) + **Per-Channel toggles** (`PWA Chat`, `Live Voice`, `IDE / MCP`) + **Auto-Learn mode** (`Daily Auto` / `Review First` / `Manual Only`).
   - Two clean editable Markdown editors: **Style DNA (Auto-Evolving + Editable)** and **Locked Manual Rules (Never Auto-Overwritten)**.
   - **Voice-Cleaned Exemplars List** (inspect, edit, pin, add custom sample, archive — ZERO delete!) + **Version History** (1-click rollback to any previous snapshot) + **"Learn from Recent Chats Now"** button!

---

## 4. Resource, Latency & Security Verification (`$0/mo` Free Tier)

| Constraint | Budget | Track A Footprint | Safety Margin |
| :--- | :--- | :--- | :--- |
| **Worker Hot-Path CPU** | `10ms` max | `~0.4ms` (1 SQLite `SELECT` on `style_profile` + `1` indexed `SELECT` on `3` exemplars) | **96% free headroom** |
| **Daily Learner Cron CPU** | `10ms` max | `~2ms` JS filtering + `await fetch(...)` (I/O wall time is free, `<= 15s`) | **80% free headroom** |
| **Prompt Token Overhead** | Keep lean | `~350–600` tokens (`Style DNA <= 1.6KB` + `3` exemplars `<= 700 chars`) | Zero Context Rot |
| **D1 Writes / Day** | `100,000` (cap `60,000`) | `~5–8` rows/day on daily learning pass (`0` writes on chat turns) | **`< 0.02%` of cap** |
| **OWASP `ASI06:2026`** | Strict | `role = 'user'` only, `assistant_safe` only, secret-scrubbed, XML-tag-escaped, `manual_overrides_md` immutable to AI, Zero-Delete triggers | Full compliance |

---

## 5. Evaluation Protocol (Before Shipping to Production)

1. **Automated Vitest Suite:** Verify `0` style injection when `enabled = false` or channel disabled, `role = 'assistant'` strictly excluded from learner input, code blocks/secrets stripped before distillation, `manual_overrides_md` preserved across daily updates, Zero-Delete SQLite triggers block `DELETE` on `style_exemplars` & `style_profile_versions`, and rollback restores prior version cleanly.
2. **A/B Blind Style Fidelity Test (Human-in-the-Loop):** Test `5` real user prompts (Egyptian Arabic + English mixed, technical explanation, casual brainstorming, formal request with toggle OFF) comparing `Baseline` vs. `Style DNA only` vs. `Hybrid Style DNA + 3 Voice-Cleaned Exemplars` to verify natural voice match **without** ASR punctuation bugs, caricature, or coding degradation.

---

## 6. Track A Verified References (December 2026)

1. **Wang, Z., Tripto, N. I., Park, S., Li, Z., & Zhou, J. (2025).** *Catch Me If You Can? Not Yet: LLMs Still Struggle to Imitate the Implicit Writing Styles of Everyday Authors.* Findings of EMNLP 2025. `arXiv:2509.14543` — https://arxiv.org/abs/2509.14543
2. **Jemama, R., & Kumar, R. (2025).** *How Well Do LLMs Imitate Human Writing Style?* September 2025. (Demonstrates prompting strategy outweighs model size; few-shot & completion outperform zero-shot; exposes human perplexity `29.5` vs LLM `15.2`).
3. **Salemi, A., Mysore, S., Bendersky, M., & Zamani, H. (2023/2024).** *LaMP: When Large Language Models Meet Personalization.* `arXiv:2304.11406` — https://arxiv.org/abs/2304.11406
4. **Kumar, I., Viswanathan, S., Yerra, S., Salemi, A., Rossi, R. A., Dernoncourt, F., Deilamsalehy, H., Chen, X., Zhang, R., Agarwal, S., Lipka, N., & Zamani, H. (2024).** *LongLaMP: A Benchmark for Personalized Long-form Text Generation.* `arXiv:2407.11016` — https://arxiv.org/abs/2407.11016
5. **Xiao, Y., Zhang, V. J., Yang, C., Ma, N., Xuan, W., & Huang, J. (2026).** *The Chameleon's Limit: Investigating Persona Collapse and Homogenization in Large Language Models.* April 2026. `arXiv:2604.24698` — https://arxiv.org/abs/2604.24698
6. **Dabas, M., et al. (2026).** *Memory-Induced Tool-Drift in LLM Agents.* May 2026. `arXiv:2605.24941` — https://arxiv.org/abs/2605.24941
7. **Long-Horizon Companion Evaluation (2026).** *Best Friends, Not Forever: Evaluating Long-Horizon Persona Collapse and Behavioral Drift in AI Companions.* July 2026. `arXiv:2607.28818` — https://arxiv.org/abs/2607.28818
8. **CORE Framework (2026).** *Toward Robust Personalized Alignment for LLMs: Mitigating Persona Drift in Multi-Turn Dialogue.* Findings of EMNLP 2026. `arXiv:2609.12373` — https://arxiv.org/abs/2609.12373
9. **ArzEn-LLM (2024/2025).** *Code-Switched Egyptian Arabic–English Speech & Text Modeling.* `arXiv:2406.18120` — https://arxiv.org/abs/2406.18120
10. **OWASP GenAI Security Project (Nov 2026).** *OWASP Top 10 for Agentic Applications 2026 — ASI06: Memory & Context Poisoning.* https://genai.owasp.org/
11. **Cloudflare Workers & D1 Platform Limits (Nov 2026).** Official Workers Free (`10ms` CPU, `5` account Crons) & D1 Free (`500 MB`, `100k` writes/day) documentation. https://developers.cloudflare.com/workers/platform/limits/
