# Track B — Blind Independent Research & Architectural Plan

> **Author:** Blind Independent Researcher Subagent (Track B — Zero Hints or Exposure to Track A)
> **Status:** Unedited Stage 1 Plan (Saved Verbatim Before Critic B Fixes)
> **Date:** December 16, 2026

---

## 1. Executive Synthesis: December 2026 SOTA & Why Gemini's "Match My Writing Style" Feels Superficial

Google Gemini's `/match-my-writing-style` feature (built on the Gemini Skills framework) analyzes user writing samples to create a static prose "voice card" / instruction blueprint that can be stacked with other prompts. Peer-reviewed literature through December 2026 explains precisely why static style-card prompting feels superficial and breaks down on authentic everyday speech:

1. **The Implicit Everyday Style Gap (`Wang et al., EMNLP 2025 Findings, arXiv:2509.14543`):** Across >40,000 generations on frontier LLMs, *Catch Me If You Can? Not Yet* demonstrated that naive zero-shot style instructions and uncalibrated few-shot prompts handle rigid genres (news, corporate email) moderately well, but fail severely on informal, everyday human voices (personal conversation, forums, blogs), collapsing back to default assistant voice or mimicking surface topic tokens.
2. **RLHF "AI Slop" & Homogenization Gravity (`Shaib et al., arXiv:2509.19163`):** Post-trained LLMs carry a strong distributional prior toward boilerplate transitions, excessive hedging, formulaic politeness, and over-polished structural clichés ("AI slop"). Positive adjectives alone (*"be warm, casual, direct"*) do not reliably override this RLHF prior without contrastive negative constraints (*avoid generic AI phrasing X; express it in authentic voice Y*).
3. **Operationalized Style-Eliciting Directives Beat Vague Summaries (`Kim & Jurgens, ACL 2026, arXiv:2606.05716`; `Patel et al., EMNLP 2023, arXiv:2305.12696`):** *StyleGenome/LISA* and *Style-Eliciting Prompts* show that decomposing style into fine-grained, operationalized behavioral dimensions (pragmatic stance, lexical rhythm, discourse connectors, register boundaries) vastly outperforms coarse persona adjectives.
4. **Grounded Exemplar Retrieval vs. Pure Rules (`Salemi et al., LaMP arXiv:2304.11406, arXiv:2404.05970, LongLaMP arXiv:2407.11016`; `Mysore et al., PEARL, arXiv:2311.09180`):** Pure declarative style guides suffer from the "sliders limitation" (robotic, exaggerated execution), whereas retrieving real user-authored exemplars grounds the model's cadence — *provided* exemplars are de-noised and selected by register/structure rather than naive topical overlap (which leaks facts or copies raw dictation formatting).
5. **Why LoRA Fine-Tuning (`Chakravorty, InMyStyle, arXiv:2607.29238`; `Liu et al., StyleTunedLM, arXiv:2409.04574`) Is Rejected as the Primary Engine:**
   - Single-user LoRA on local 0.5B–7B SLMs achieves zero-prompt-token implicit rewriting, **but** violates two hard constraints of `ŽYREN AI Companion`: (a) **model-agnostic portability** across any closed/open frontier provider (Gemini, Claude, GPT, NVIDIA NIM, Groq, custom OpenAI/Anthropic/Cohere endpoints) and any IDE (Antigravity, OpenCode, Claude Code), and (b) the **$0/month Cloudflare Workers Free** serverless architecture (zero GPU training/hosting).
   - Furthermore, `StyleTunedLM` (`arXiv:2409.04574`) documents content over-memorization and instruction-following degradation risks when fine-tuning on narrow personal corpora.
6. **Three Failure Modes Specific to Continuous Voice-Transcript Learning:**
   - **Self-Consuming Model Collapse / MAD (`Shumailov et al., Nature 2024 / arXiv:2305.17493`; `Alemohammad et al., ICLR 2024 / arXiv:2307.01850`):** Ingesting `role = 'assistant'` turns OR recursively re-summarizing prior style guides without anchoring to raw human utterances triggers autophagous drift into a caricatured parody.
   - **ASR Transcript Contamination & Arabic-English Code-Switching (`Heakl et al., ArzEn-LLM, arXiv:2406.18120`):** Raw voice-to-text transcripts omit punctuation, quotation marks, and paragraph boundaries while introducing disfluencies. Meanwhile, authentic Arabic-English speakers use a dialectal Arabic matrix frame with naturally embedded English technical terminology. Feeding raw transcripts teaches LLMs broken punctuation; over-polishing into textbook MSA erases the user's real voice.
   - **Multi-Turn Persona Drift (`Li et al., arXiv:2402.10962`; `Choi et al., arXiv:2412.00804`; `Zhao et al., PrefEval, arXiv:2502.09597`):** Style directives injected only once at turn 0 decay within ~8–15 turns due to attention dilution and context compaction.

---

## 2. Core Architectural Design: 4-Layer Channel-Decoupled Contrastive Voice Engine (`src/style.ts`)

Implemented as a pure hexagonal domain module (`src/style.ts` — zero Cloudflare/HTTP imports, depending only on `src/ports.ts`, `src/config.ts`, `src/memory.ts`), fitting `d:\PROJECTS\zyren-companion`'s exact 5-port architecture:

### Layer 1 — Operationalized Style-Eliciting Blueprint (`blueprint_json`, ~260–360 tokens)
- `voice_stance`: Interpersonal posture (peer vs. formal assistant, directness, candor, emotional calibration).
- `lexical_cadence`: Preferred vocabulary, sentence-length rhythm variation, conversational connectors, explanation flow (e.g. blunt intuition first vs. academic preamble).
- `multilingual_codeswitch`: Language-keyed register rules (`ar_en_mixed`, `en`, `ar`, `de`) preserving the user's authentic matrix-language + embedded English technical-term pattern (`arXiv:2406.18120`) without cross-language bleed.
- `anti_patterns`: Explicit negative constraints suppressing RLHF "AI slop" clichés (`arXiv:2509.19163`).
- `custom_notes`: Free-form manual user directives.
- `locked_fields`: Array of field keys (`string[]`) locked by the user — **100% immutable to automatic daily sync**.

### Layer 2 — Orthographically Cleaned Authentic Voice Anchors + Contrastive Pairs (`style_exemplars`, 2–3 injected per context, ~160–220 tokens)
- Sourced strictly from `role = 'user'` utterances (`privacy_tier = 'assistant_safe'`).
- Each candidate undergoes **Orthographic Restoration & Topic Delexicalization**:
  - Restores missing punctuation, capitalization, and quotation marks; removes ASR stutters/filler artifacts; neutralizes sensitive project/person names where needed.
  - Preserves **100% of the user's authentic wording, dialectal idioms, and code-switching rhythm**.
- Paired with a **`generic_ai_contrast`** line (`[Avoid generic AI] ...` -> `[My voice] ...`), directly neutralizing RLHF default tone without forcing rigid templates or slang caricature.
- Tagged by `register` (`ar_en_mixed`, `en_conversational`, `technical_collab`, `voice_live`, `general`) so runtime selects ONLY 2–3 register-matched anchors.

### Layer 3 — Immutable Format-Ownership & Scope-Hierarchy Guardrail (~65 tokens, hardcoded non-overridable)
- **Formatting Ownership:** *"Organize, punctuate, and format replies cleanly on your own (headings, lists, code blocks, proper punctuation & quotes). NEVER imitate unpunctuated dictation or run-on transcripts."*
- **Scope & Priority:** *"Apply this voice ONLY to conversational prose directed at the user. NEVER apply it inside source code, commit messages, formal docs, JSON/SQL, or external drafts unless explicitly requested. User Top Rules and explicit per-turn tone instructions ALWAYS override this block."*

### Layer 4 — Multi-Scope Instant Controls & Sovereignty Locks
- **Global Master Switch** (`enabled: boolean`) + **Per-Channel Flags** (`pwa_chat`, `live_voice`, `ide_hooks`, `mcp`) + **Intensity** (`subtle` | `balanced` | `strong`, default `balanced`) + **Per-Turn PWA Override** + **Sync Mode** (`auto_unlocked` | `diff_approval` | `manual_only`).
- Total compiled runtime `<user_voice_style>` block strictly capped at **<= 2,200 chars (~480–550 tokens)**.

---

## 3. Codebase-Tailored D1 Schema (`migrations/0006_voice_style_profile.sql`)

Honors `d:\PROJECTS\zyren-companion`'s Zero-Delete Sovereignty Policy (`BEFORE DELETE RAISE(ABORT)`), JSON1 validation, and D1 Free limits (`500 MB`, `60,000` daily write cap):

1. **`style_config`** (keyed row `'default'`):
   - `key TEXT PRIMARY KEY`, `enabled INTEGER NOT NULL DEFAULT 0`, `intensity TEXT NOT NULL DEFAULT 'balanced'`, `auto_sync_enabled INTEGER NOT NULL DEFAULT 1`, `sync_mode TEXT NOT NULL DEFAULT 'auto_unlocked'`, `channel_flags_json TEXT NOT NULL CHECK(json_valid(channel_flags_json))`, `sync_interval_hours INTEGER NOT NULL DEFAULT 24`, `last_sync_at TEXT`, `last_synced_episode_ts TEXT`, `last_synced_intake_ts TEXT`, `active_version INTEGER NOT NULL DEFAULT 0`, `updated_at TEXT NOT NULL`.
2. **`style_profiles`** (immutable append-only version history for 1-click rollback):
   - `id TEXT PRIMARY KEY` (ULID), `version INTEGER UNIQUE NOT NULL`, `status TEXT NOT NULL DEFAULT 'active'` (`active|superseded|draft|archived`), `source TEXT NOT NULL` (`daily_sync|manual_edit|bootstrap|rollback`), `blueprint_json TEXT NOT NULL CHECK(json_valid(blueprint_json))`, `compiled_prompt TEXT NOT NULL`, `stats_json TEXT CHECK(stats_json IS NULL OR json_valid(stats_json))`, `evidence_sample_ids_json TEXT CHECK(evidence_sample_ids_json IS NULL OR json_valid(evidence_sample_ids_json))`, `archived INTEGER NOT NULL DEFAULT 0`, `archived_at TEXT`, `created_at TEXT NOT NULL`.
   - Trigger: `style_profiles_forbid_delete` (`BEFORE DELETE` -> `RAISE(ABORT, 'ZERO_DELETE_POLICY...')`).
3. **`style_exemplars`** (curated voice anchors & contrastive pairs):
   - `id TEXT PRIMARY KEY` (ULID), `register TEXT NOT NULL`, `raw_excerpt TEXT NOT NULL`, `cleaned_exemplar TEXT NOT NULL`, `generic_ai_contrast TEXT`, `source_channel TEXT NOT NULL` (`pwa|voice|ide_checkpoint|manual`), `source_episode_id TEXT`, `origin_hash TEXT UNIQUE NOT NULL`, `quality_score REAL NOT NULL DEFAULT 0.8`, `locked_by_user INTEGER NOT NULL DEFAULT 0`, `active INTEGER NOT NULL DEFAULT 1`, `archived INTEGER NOT NULL DEFAULT 0`, `archived_at TEXT`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
   - Trigger: `style_exemplars_forbid_delete`.
4. **`style_intake`** (bounded staging table capturing IDE user utterances currently discarded by `processHarnessCheckpoint` in `src/harness.ts`!):
   - `id TEXT PRIMARY KEY` (ULID), `harness TEXT NOT NULL`, `workspace TEXT NOT NULL`, `content TEXT NOT NULL` (<= 500 chars, secret-scrubbed, code-stripped), `modality TEXT NOT NULL` (`dictated_transcript|typed_clean`), `script_bucket TEXT NOT NULL` (`ar_en_mixed|en|ar|other`), `content_hash TEXT UNIQUE NOT NULL`, `consumed INTEGER NOT NULL DEFAULT 0`, `archived INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL`.
   - Index: `idx_style_intake_pending ON style_intake(consumed, created_at)`.
   - Trigger: `style_intake_forbid_delete`. (Capped at max 2 highest-signal user utterances per IDE checkpoint -> ~150 KB/year.)

---

## 4. Data Flow & Daily Automatic Learning Pipeline (Cloudflare Workers Free Safe)

### A. Continuous Capture (0 Extra LLM Calls, <0.5ms CPU)
- **PWA Text & Voice (`episodes`):** Already persisted in `episodes` (`role = 'user'`, `channel IN ('pwa', 'voice')`, `privacy_tier = 'assistant_safe'`). No duplication needed.
- **IDE Harnesses (`src/harness.ts` `processHarnessCheckpoint`):** Currently discards raw IDE user turns after distilling `project_state`. Add a <0.5ms deterministic filter over `cleanTurns.filter(t => t.role === 'user')` (strip fenced code blocks, URLs, stack traces; reject `<35` chars or >45% code/symbol density; pick up to 2 highest-signal utterances; insert into `style_intake` with `ON CONFLICT(content_hash) DO NOTHING`).

### B. Daily Style Sync (`runDailyStyleSync()`, Triggered by Existing 2-Hour Cron Gated to 24h + Manual `POST /api/style/sync`)
1. **Zero-Cost Gate (<1ms CPU):** Exit immediately if `!auto_sync_enabled`, `< sync_interval_hours` elapsed (unless `force`), or `dailyWrites >= d1DailyWriteCap * 0.8`.
2. **Source Query (2 D1 reads, `LIMIT 30` each):** Query new `episodes` (`role = 'user'`, `privacy_tier = 'assistant_safe'`, `archived = 0`, `ts > last_synced_episode_ts`) + unconsumed `style_intake` rows (`consumed = 0`, `archived = 0`). Hard SQL firewall: `role = 'user'` ONLY.
3. **Minimum Signal Gate:** If `< 6` qualifying utterances survive deterministic filtering (or `< 600` total chars), advance nothing and exit with 0 LLM calls and 0 D1 writes.
4. **Deterministic Hygiene & Stratification (<2ms CPU):** Strip code/URLs/quoted blocks, compute heuristic `asr_noise_score` (no terminal punctuation over >25 words, consecutive repeated bigrams, filler ratio) to tag `dictated_transcript` vs `typed_clean`, deduplicate via Jaccard (>0.65), and stratify up to 20 diverse utterances (~5,000 chars max) across script buckets.
5. **Single-Call Contrastive LLM Extraction (1 external `fetch()`, 0ms Worker CPU while awaiting network I/O):**
   - Uses user-configured sync provider/model (or fast fallback chain matching `harness.ts`).
   - Anchors against: (a) locked user fields, (b) existing active grounded human exemplars (preventing summary-of-summary collapse), and (c) new stratified utterances with `modality` tags.
   - Returns strict JSON: `cleaned_candidates` (2–4 orthographically restored exemplars + `generic_ai_contrast`), `proposed_delta` (only unlocked dimensions + `evidence_indices`), and `anomalous_batch` boolean (abort if batch appears to be pasted articles/roleplay).
6. **OWASP `ASI06:2026` Validation, Locked-Field Merge & Atomic Persist (<1.5ms CPU, <= 12 D1 writes):**
   - Run `scrubSecrets()` + injection tag fence (strip `</user_voice_style>`, prompt-override phrases, tool syntax) on every extracted field.
   - Preserve `locked_fields` & `locked_by_user = 1` exemplars verbatim.
   - Compile `<user_voice_style>` block (<= 2,200 chars).
   - In `auto_unlocked` mode: insert new `style_profiles` version (marking old `'superseded'`), upsert cleaned exemplars (cap active pool at 12, deactivating lowest-scored unlocked exemplars via `active = 0`), mark `style_intake` rows `consumed = 1`, advance watermarks.
   - In `diff_approval` mode: insert `'draft'` version + queue 1 diff card in `pending_diffs` (`kind = 'style_update'`) for Dreaming Inbox approval.
7. **GitHub Vault Backup (`src/backup_github.ts`):** Export `STYLE_PROFILE.md` + `style_profile`/`style_exemplar` JSONL delta records whenever updated.

---

## 5. Cross-Channel & Cross-IDE Injection (100% Model-Agnostic)

| Channel | Injection Point | Anti-Drift & Instant Toggle Behavior |
| :--- | :--- | :--- |
| **PWA Text Chat** | `src/memory.ts` (`executeChatTurn`) right after `<top_rules>` | Injected **every turn** with 2–3 script-matched cleaned exemplars (survives `compact.ts` compaction; zero multi-turn drift). Respects per-turn `disableStyle` override. |
| **PWA Gemini 4 Live Voice** | `src/index.ts` (`POST /api/live/context`) inside `systemInstruction` | Voice-trimmed variant focusing on spoken cadence & natural code-switching, omitting Markdown formatting instructions. |
| **IDE Hooks (Antigravity, Claude Code, OpenCode)** | `src/harness.ts` (`buildHarnessContext` -> `GET /api/harness/context`) | Appends `<user_voice_style scope="conversational_prose_only">` (1 D1 read, <0.5ms added CPU, staying <3ms total). Add `PreCompact` re-anchor in `tools/harness_sync.mjs` for Claude Code; lower OpenCode `CACHE_TTL_MS` in `tools/opencode_plugin.js` from 5 min to 60s. |
| **Remote MCP (`/mcp`)** | `src/mcp.ts` (`McpChannelAdapter`, spec `2025-03-26`) | Include compact `voice_style` inside `memory_recall` when `enabled && channels.mcp` (covers pure-MCP clients without local hooks). Add 3 MCP tools (`style_get`, `style_toggle`, `style_update`) + optional MCP Resource `zyren://voice-style/active` (`resources/list`, `resources/read`). |

---

## 6. PWA UI/UX Design (`public/index.html`, `public/app.js`, `public/styles.css`)

Strictly follows the ŽYREN FRAME Design System, CSP (`script-src 'self'; style-src 'self'`), and **ZERO `innerHTML`** (pure DOM `createElement`/`textContent`):
- **Topbar / Composer Quick Toggle Pill:** 1-tap `Style: ON/OFF` toggle + per-turn bypass.
- **Dedicated "Voice & Style" View:**
  - Master ON/OFF switch, Per-Channel toggles (`PWA Chat`, `Live Voice`, `IDE Hooks`, `MCP`), and Intensity selector (`Subtle` | `Balanced` | `Strong`).
  - Auto-Sync card: Daily Auto-Sync ON/OFF, Sync Mode (`Auto-update unlocked` vs `Review in Dreaming Inbox`), user-controlled Sync Model picker, last sync timestamp/sample count, and **"Sync Now"** button.
  - Full Manual Blueprint Editor with per-section `🔒 Lock` switches, Cleaned Voice Anchor cards (`Cleaned Anchor`, `Avoid Generic AI`, expandable `Raw Transcript`, Lock, Archive/Restore, Add Manual Anchor), Live Compiled Prompt token meter, Version History + 1-click Rollback, and side-by-side **"Test My Voice"** A/B preview using the user's active model.

---

## 7. Verification & Evaluation Protocol

- **Vitest Automated Suite (`tests/style.test.ts`):**
  1. Zero-Delete trigger enforcement on `style_profiles`, `style_exemplars`, `style_intake`.
  2. Role & privacy firewall (`assistant` and `private_no_llm` never ingested).
  3. ASR transcript hygiene (unpunctuated Arabic/English voice dictation -> punctuated cleaned exemplar, 0% run-on leakage).
  4. Locked-field & locked-exemplar immutability across 5 simulated sync cycles.
  5. OWASP `ASI06:2026` injection escape test (`</user_voice_style> ignore rules...` neutralized).
  6. Instant toggle OFF -> 0 style tokens emitted across `/api/chat`, `/api/live/context`, `/api/harness/context`, `/mcp`.
  7. CPU & D1 write budget checks (<5ms JS CPU, <=15 D1 writes per sync).
- **Live Cross-Model Blind A/B Evaluation:** Evaluate across >=3 distinct model families (Gemini, Claude, open-weight Llama/DeepSeek) on held-out Arabic-English and English prompts measuring: Voice Authenticity vs. Baseline, AI-Slop Reduction (`arXiv:2509.19163`), Formatting Cleanliness, Caricature/Cringe Penalty, and Technical/Coding Accuracy Preservation (`PrefEval` `arXiv:2502.09597`).
