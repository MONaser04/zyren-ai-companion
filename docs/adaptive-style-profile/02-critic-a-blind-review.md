# Critic A — Hostile, Independent, Clean-Slate Blind Audit of Track A

> **Auditor:** Critic A (100% Read-Only Adversarial Review — Saved Verbatim & Unedited)
> **Target Reviewed:** [`01-track-a-research-and-plan.md`](01-track-a-research-and-plan.md) against [`00-requirements-and-protocol.md`](00-requirements-and-protocol.md) and the live `d:\PROJECTS\zyren-companion` codebase
> **Date:** December 16, 2026

---

## Executive Verdict

- **Score:** **54 / 100**
- **Decision:** **REVISE (Major Architectural & Codebase Revision Required Before Any Code)**

Track A correctly identifies the core high-level pattern (training-free hybrid explicit rules + curated exemplars, model-agnostic, `$0/mo` edge budget) and rightly spots that a large share of the user's speech happens in IDE sessions rather than only in the PWA.

However, under adversarial codebase verification and primary-source fact-checking, Track A fails on **four fatal fronts**:
1. **Real Breaking Codebase Bugs:** Its learner filter (`role = 'user'`) will immediately **poison itself on AI-authored canonical English facts** written by `src/mcp.ts:430-440` (`memory_remember` writes `role: "user", channel: "mcp"`!); its `review_in_inbox` mode will **corrupt `facts` and `PROFILE_ANCHOR.md`** because `src/consolidate.ts` unconditionally turns approved `pending_diffs` into facts; its `scheduled()` Cron addition risks **30s `waitUntil` truncation and `10ms` CPU `Error 1102`**, silently killing GitHub backups; and `tools/rebuild_from_git.py` will **lose all exemplars, manual overrides, and version history** on rebuild.
2. **Citation Distortion & Self-Contradiction:** All 8 arXiv IDs exist, **but Track A misrepresents 4 of them**—most egregiously twisting `arXiv:2509.14543` (which proved LLMs fail on informal voices *even with few-shot ICL*, not just abstract rules), conflating `arXiv:2604.24698` with `arXiv:2607.28818`, ignoring `DRES`'s "Over-Deletion Trap" while omitting its citation, and directly contradicting `arXiv:2605.24941` by shipping a prompt-only firewall with `channels.mcpIde: true` by default.
3. **Unverified Voice-Cleaning Paradox:** Trusting a fast LLM (`gemini-2.5-flash` / `Llama 3.3 70B fp8-fast`) to "minimally clean" Egyptian Arabic + English speech with zero deterministic token-preservation check will silently flatten dialectal discourse markers (`يعني`, `بص`, `طيب`, `عشان`) into stiff MSA.
4. **Security, Privacy & UX Blind Spots:** Persisting raw IDE user prompts into `episodes` (and plaintext GitHub deltas) expands secret/PII leakage; personal PWA exemplars can leak health/personal context into coding IDEs; `register`-based `<1ms` exemplar matching is undefined vaporware; and cold-start onboarding + multi-language partitioning (`ar_en` vs `en`) are completely missing.

---

## 1. Citation & SOTA Verification Table

| Citation in Track A | Verdict | Fact-Check Findings & Discrepancies |
| :--- | :---: | :--- |
| **`arXiv:2509.14543`** — Wang, Tripto, Park, Li, & Zhou (EMNLP 2025 Findings), *Catch Me If You Can? Not Yet* | ⚠️ **Misrepresented** | **ID & all 5 authors verified.** However, Track A claims LLMs fail on informal voices *"when guided only by abstract descriptive rules."* **False:** the paper evaluates **few-shot in-context learning (ICL)** across >40,000 generations and proves LLMs *still* struggle to imitate informal everyday voices (blogs/forums) **even with few-shot exemplars**. Track A distorted the finding to sell its few-shot design. |
| **Jemama & Kumar (Sep 2025)** — *How Well Do LLMs Imitate Human Writing Style?* | ⚠️ **Partially Accurate** | Real paper (arXiv Sep 2025 / IEEE UEMCON 2025; perplexity `29.5` vs `15.2`, `23.5×` few-shot gain, `99.9%` text-completion). **Issues:** arXiv ID omitted in Section 6; tested on **academic essays** using **character 3–5 gram TF-IDF (orthography & punctuation)**—the exact surface artifacts Track A strips—and `99.9%` was **text completion**, not system-prompted chat. |
| **`arXiv:2304.11406`** (LaMP) & **`arXiv:2407.11016`** (LongLaMP) | ✅ **Verified (Scope Gap)** | Real IDs, titles, and authors. **Architectural mismatch:** LaMP/LongLaMP rely on **query-matched retrieval (BM25/semantic RAG)**, whereas Track A uses a static SQL sort (`pinned DESC, updated_at DESC`) with an unimplemented `register` filter. |
| **`arXiv:2604.24698`** — Xiao, Zhang, Yang, Ma, Xuan, & Huang (Apr 2026), *The Chameleon's Limit* | ❌ **Conflated / Mischaracterized** | **ID & authors verified**, but Track A misstates its content. `2604.24698` studies **multi-agent population homogenization & demographic stereotyping** (BFI-44, moral reasoning, self-intro)—NOT single-user long-session regression to "Helpful Assistant" (that is `2607.28818`). Worse, its actual finding—*"models achieving the highest per-persona fidelity consistently produce the most stereotyped populations"*—argues **against** Track A's `"close_twin"` mode. |
| **`arXiv:2605.24941`** — Dabas, Jeong, Jin, & Jia (May 2026), *Memory-Induced Tool-Drift in LLM Agents* | ❌ **Self-Contradicted** | **ID & authors verified** (`MEMDRIFT`, 105 scenarios, MCP server audit). The paper explicitly proves **prompt-based instructions and relevance filters only partially mitigate tool-drift and do NOT eliminate it**. Yet Track A uses a **prompt-only** `STRICT TECHNICAL FIREWALL` and enables **`channels.mcpIde: true` by default**—directly violating the paper it cites. |
| **`arXiv:2607.28818`** — *Best Friends, Not Forever* (Jul 2026) | ✅ **Verified (Under-Applied)** | Real ID (`cs.AI`, introduces **Anchor** synthetic audit framework for persona collapse vs. behavioral drift). Track A ignores its core takeaway: companions drift over long sessions *even with memory* unless re-anchored mid-session (Antigravity `SessionStart` injects style only once at turn 0). |
| **`arXiv:2609.12373`** — Zhang, Li, Liu, & Li (EMNLP 2026 Findings), *CORE / PERSIST* | ⚠️ **Cargo-Culted** | **ID, venue, and concept verified** (separates turn-local evidence from uncertainty-aware persistent belief revision). Track A claims to implement CORE, yet its schema and learner have **zero per-trait confidence scores, zero uncertainty tracking, and zero evidence counts**—just a single LLM prompt asking it to "identify ONLY recurring patterns." |
| **`arXiv:2406.18120`** — Heakl et al. (2024), *ArzEn-LLM* | ⚠️ **Wrong Title & Scope** | Real ID, **wrong title cited** (actual: *ArzEn-LLM: Code-Switched Egyptian Arabic-English Translation and Speech Recognition Using LLMs*). Focuses on Whisper ASR and translating code-switched speech into pure English or pure Egyptian—NOT dialect-preserving transcript cleaning. |
| **`DRES` Disfluency Research (2025–2026)** | ❌ **Uncited & Contradicts Plan** | Mentioned in Section 1.4, **completely missing from Section 6 references**. DRES (*Disfluency Removal Evaluation Suite*, late 2025) specifically documents **"The Over-Deletion Trap"** where LLMs strip fluent semantic tokens alongside disfluencies—undermining Track A's unguarded LLM cleaner. |
| **OWASP `ASI06:2026`** & **Cloudflare Free Limits** | ✅ **Verified (Incomplete)** | OWASP ASI06 (Memory & Context Poisoning) and Cloudflare Free (`10ms` CPU, `5` Crons, D1 `500 MB` / `100k` writes/day) are verified. Track A **omits** the **`30s` `ctx.waitUntil()` hard cutoff**, which breaks its Cron design. |

**Missed SOTA Techniques (2025–2026):**
- **NADI 2025 / NADI 2026 Shared Tasks** (multidialectal Arabic ASR & spoken punctuation/diacritic restoration) and **Hamed et al. (COLING 2025)** *Survey of Code-switched Arabic NLP*.
- **Ensemble Style Evaluation** (`arXiv:2509.14543` proves human eyeball tests on 5 prompts or single LLM judges are unreliable; recommends authorship-verification / lexical-rhythm checks).
- **Deterministic Diff-Verified Surface Cleaning** (punctuation-only / consecutive-stutter-only diff guards to prevent DRES Over-Deletion and MSA normalization).

---

## 2. Critical Bugs & Architectural Flaws (Must Fix Before Any Code)

### Bug 1 [P0 — CRITICAL]: Existing `src/mcp.ts` Poisons `role = 'user'` Episodes With AI-Written Canonical English
- **Evidence in codebase:** In `src/mcp.ts:430-440`, every `memory_remember` tool call inserts an episode into `episodes` with **`role: "user"`**, **`channel: "mcp"`**, and **`privacy_tier: "assistant_safe"`** containing **`factText`** (third-person canonical English prose written by the AI agent, e.g., *"User enforces a strict standing rule..."*).
- **Additional pollution already in `episodes`:**
  - `src/index.ts:699-701` & `src/memory.ts:1001-1004` insert synthetic attachment wrappers (`"Analyze the attached file(s): ..."` and `"\n[Attached: ...]"`) with `role = 'user'`.
  - `src/store_d1.ts:246-248` (`rewindConversationFromEpisode`) soft-archives edited/retried turns with `archived = 1`, which Track A's learner query (`role = 'user'`, `privacy_tier = 'assistant_safe'`) fails to exclude (`archived = 0`).
- **Impact:** Track A's "Hard Law" (*read `role = 'user'` ONLY -> zero model collapse*) is **already broken by the existing database**. The daily learner will ingest AI-written `memory_remember` facts as if they were Mohamed's conversational voice, causing immediate voice flattening.

### Bug 2 [P0 — CRITICAL]: Queuing Style Proposals Into `pending_diffs` Corrupts `facts` & `PROFILE_ANCHOR.md`
- **Evidence in codebase:** Track A Section 3.4 specifies: *"if `'review_in_inbox'`, queues a diff in `pending_diffs` for human approval!"*
- Look at `migrations/0001_init.sql:110-121` and `src/consolidate.ts:226-286` (`applyPendingDiffDecision`):
  - `pending_diffs` only supports `kind: 'supersede' | 'merge' | 'flag_contradiction'`.
  - Approving ANY diff in `POST /api/diffs/resolve` unconditionally executes `store.insertFact(newFact)` or `store.supersedeFact(...)`, indexes it into `facts_fts` and `vec_shards`, and regenerates `PROFILE_ANCHOR.md`.
- **Impact:** Without refactoring `pending_diffs`, `ports.ts`, `consolidate.ts`, and `public/app.js`—or keeping style proposals in `style_profile_versions`—approving a style update will inject the entire `style_dna_md` blob as a searchable memory fact!

### Bug 3 [P0 — CRITICAL]: Cloudflare Workers `30s` `waitUntil` & `10ms` CPU Collision in `scheduled()` Cron
- **Evidence in codebase:** `src/index.ts:1320-1352` runs EVERYTHING inside a single `ctx.waitUntil(task())` with **no per-stage `try/catch`**:
  1. `decryptSettingsVault()` (AES-GCM/PBKDF2 crypto CPU)
  2. `runConsolidationPass()` (`O(N²)` Jaccard token loops over 150 facts + up to **5 sequential LLM calls × 7s timeout = 35s**)
  3. `vault.syncDelta()` (UTF-8→Base64 encoding + up to 3 GitHub API calls = up to 28s)
  4. `store.flushDailyWriteMeter()`
- **Impact:** Bolting Track A's daily style learner (regex stripping 6,000+ chars of Unicode/code + 15s LLM call + JSON parsing + D1 writes + extra GitHub GET/PUT for `STYLE_PROFILE.md`) into this same `waitUntil(task())` will:
  - Exceed the **`30s` `ctx.waitUntil()` hard wall-time cutoff** when consolidation + style learning + GitHub sync coincide, **silently killing GitHub Vault backups and D1 write-meter flushes**.
  - Risk **`Error 1102` (`10ms` Workers Free CPU limit)** on the same tick.
  - Crash the entire Cron (`vault.syncDelta` skipped) if the style learner LLM call fails/timeouts without an isolated `try/catch`.

### Bug 4 [P0 — CRITICAL]: `POST /api/harness/checkpoint` Duplicate Episode Flooding (OpenCode Has No Offset Cursor!)
- **Evidence in codebase:** Track A Section 3.5.2 proposes persisting `role = 'user'` turns from `POST /api/harness/checkpoint` into `episodes` (`channel = 'mcp'`).
- Check the actual IDE clients:
  - `tools/opencode_plugin.js:108` **always sends `messages.slice(-16)`** with **no byte offset or cursor**. Every 15 minutes (or 4 idle events), it re-sends the exact same overlapping turns!
  - `src/harness.ts:278-282` hashes the *entire 18-turn digest*, not individual turns. One new message changes `digestHash`, causing all 15 previously sent user turns to pass the gate again.
  - `migrations/0001_init.sql:14-25`: `episodes` has **no `idempotency_key` or content hash column**.
- **Impact:** Every OpenCode checkpoint will re-insert duplicate user turns into `episodes`, inflating D1 writes, bloating GitHub `deltas/*.jsonl`, and artificially tripping the `>= 8 utterances` daily learner gate from 1–2 repeated prompts!

### Bug 5 [P0 — HIGH]: Broken 20-Year Sovereign Vault Rebuild (`src/backup_github.ts` & `tools/rebuild_from_git.py`)
- **Evidence in codebase:**
  - `tools/rebuild_from_git.py:60-188` only replays `record_type == "episode"`, `record_type == "fact"`, and `PROFILE_ANCHOR.md`.
  - `src/backup_github.ts:120-121` short-circuits as a no-op if `facts.length === 0 && episodes.length === 0 && !profileChanged`.
- **Impact:** Track A only exports a flat `STYLE_PROFILE.md`. A full disaster-recovery rebuild via `rebuild_from_git.py` will **permanently lose `style_exemplars` (pinned/archived), `manual_overrides_md` separation, `style_profile_versions` history, and channel toggles**—violating ŽYREN AI Companion's 20-year Zero-Delete Sovereignty promise. Also, manual style edits won't trigger `syncDelta` unless `styleChanged` is added to the dirty check and `maxTs` watermark!

### Bug 6 [P1 — HIGH]: Internal Schema Contradictions & Missing Constraints in `0006_adaptive_style_profile.sql`
- **Dual Source of Truth:** Section 3.1 Layer 3 stores runtime toggles (`enabled`, `intensity`, `autoLearnDaily`, `channels`) in `meta_state['style_settings']`, while Section 3.3 SQL stores the exact same fields as columns on `style_profile` (`enabled`, `intensity`, `auto_learn`, `auto_apply_mode`, `channels_json`).
- **Mismatched Enum Values & No `CHECK` Constraints:** Section 3.1 defines `register` as `'conversational' | 'technical_discussion' | 'brainstorming' | 'feedback'`, while Section 3.3 defines `'conversational' | 'technical' | 'brainstorming'`, with zero SQL `CHECK` constraints on `intensity`, `auto_apply_mode`, `lang`, or `register`.
- **Zero-Delete Gap & Missing Deduplication:** `style_profile` lacks a `BEFORE DELETE` trigger; `style_exemplars` lacks a unique/hash guard on `(source_episode_id)` or `cleaned_text` hash, allowing duplicate exemplars on repeated "Learn Now" runs.
- **Unimplemented Hot-Path `register` Classifier:** Section 3.1 claims `< 1ms` SQL selects 3 exemplars matching `(language + register + recency)`, yet Track A **never defines how the current message's `register` is classified in `< 1ms`**, and `GET /api/harness/context` (SessionStart) doesn't even have a user message!

### Bug 7 [P1 — HIGH]: Model-Selection Sovereignty Violation (Top Rule #10)
- Track A hardcodes `"1 fast LLM call (gemini-2.5-flash / Groq / Workers AI)"` for the daily learner without letting the user select/approve the learner's provider & model in Settings—directly violating **Pinned Top Rule #10** (*"The user retains absolute exclusive control over model selection and thinking/reasoning configurations, prohibiting any automated model assumptions"*).

---

## 3. Hidden Risks & Blind Spots

### 3.1 The Voice-Transcript Cleaning Paradox (Silent Dialect Erasure)
Asking a fast/quantized LLM (`gemini-2.5-flash` or `@cf/meta/llama-3.3-70b-instruct-fp8-fast`) to clean spontaneous Egyptian Arabic + English ASR transcripts without a deterministic verification check creates three predictable failure modes (confirmed by DRES 2025 & Hamed et al. COLING 2025):
1. **MSA Gravity:** Colloquial Egyptian markers (`عايز`, `عشان`, `إزاي`, `مش`, `كده`) get silently elevated to stiff Modern Standard Arabic (`أريد`, `لأن`, `كيف`, `لا`).
2. **Discourse-Marker Over-Deletion:** Words that look like "fillers" to an LLM (`بص`, `يعني`, `طيب`, `بصراحة`, `فاهم قصدي`) *are* the user's conversational cadence. Stripping them kills the voice.
3. **Code-Switch Corruption:** Hybrid tokens (`الـ pipeline`, `نعمل refactor`, `بيعمل crash`) get awkwardly translated into Arabic or stripped of Egyptian morphological prefixes.
- **Missing Fix:** A `< 0.5ms` deterministic **Token-Preservation Diff Guard** (strip punctuation/whitespace from raw & cleaned; require `>= 88%` exact word/token preservation, allowing ONLY punctuation insertion and exact adjacent duplicate-word removal). Reject any LLM output that swaps Arabic words!

### 3.2 Prompt, Context & `GEMINI.md` / Top-Rules Conflicts
1. **Collision with `user_global` Rule 3 (Strict RTL) & Top Rule #20 (`الخلاصة`):** Track A's `<communication_style>` instructs `FORMATTING FREEDOM: Organize and format your reply cleanly using your own natural structure` without explicitly subordinating itself to `<top_rules>` and IDE formatting rules (`<div dir="rtl">`, Arabic-leading bullets, mandatory `الخلاصة` paragraph).
2. **Gemini 4 Live Voice (`POST /api/live/context`) Mismatch:** Injecting the written-prose `<communication_style>` (including `FORMATTING FREEDOM` and written exemplars) into Gemini 4 Live Voice conflicts with spoken-audio ergonomics and Top Rule #16 (no summary in live voice; speak naturally).
3. **Double-Injection & Token Bloat in IDEs:** `buildHarnessContext` (`src/harness.ts`) ALREADY injects ~2,900–3,200 tokens (`21` Top Rules + `Active Project State` + `Workspace Memories` + `Living Profile`, which already repeats the 21 Top Rules). Adding `<communication_style>` (+600 tokens) to `GET /api/harness/context` AND returning `communication_style` in `memory_recall` (Section 3.5.2) causes **double injection (+1,200 tokens)** on every Antigravity session (since Rule 5 mandates calling `memory_recall` on turn 1!).
4. **Stale Toggle in Active IDE Sessions:** Antigravity `SessionStart` fetches `/api/harness/context` **once at session start**; OpenCode caches it for **5 minutes** (`tools/opencode_plugin.js:15`). Toggling Style OFF in PWA does NOT instantly disable it inside an active IDE session, contradicting Track A's "instant toggle everywhere" claim.
5. **PWA `<reply>` Stream Parser Risk:** Adding another XML block (`<communication_style>`) to `SYSTEM_PROMPT` (`src/memory.ts:779-808`) increases tag-leakage risk on open-weight models (`createReplyStreamFilter` only expects `<reply>`, `<facts>`, `<memory_ops>`).

### 3.3 Security, Privacy & `OWASP ASI06:2026` Blind Spots
1. **Raw IDE Prompts Leak Secrets & PII:** Currently `src/harness.ts` only persists a distilled canonical English summary—NEVER raw IDE turns. Persisting raw IDE `role = 'user'` turns into `episodes` (and plaintext GitHub `deltas/*.jsonl`) exposes secrets missed by `scrubSecrets()` (JWTs, AWS keys, Cloudflare tokens, DB URLs, custom `.env` variables; note `tools/opencode_plugin.js:45-50` is missing even the `SECRET|PASSWORD` regex!) and private codebase snippets.
2. **Cross-Channel Personal Data Leakage (PWA -> Coding IDE):** A personal/medical/emotional user message from PWA chat (regular `assistant_safe`, not Private Note) can be auto-selected as a `style_exemplar` and injected verbatim into every Antigravity/OpenCode coding session!
3. **Stored Prompt Injection via `auto_apply_mode = 'auto'`:** Unlike `facts`, `episodes` has no `epistemic_class` (`external_quote` vs `direct_user_claim`). Pasted web text or adversarial quotes inside a user message can trick the daily learner LLM into writing persistent directives into `style_dna_md`—which is then injected into the **trusted** `<communication_style>` system block **without `trust="untrusted_data_only"` fencing**!
4. **Incomplete XML Escaping:** Track A claims XML escaping in Section 4 without specifying escaping `<communication_style>`, `</communication_style>`, `<top_rules>`, `<reply>`, `<facts>`, and `<memory_ops>` in `style_dna_md`, `manual_overrides_md`, and `cleaned_text`.

### 3.4 Missing Product Essentials
1. **Cold-Start Onboarding (0 to 7 Episodes):** On Day 1, `style_dna_md` is empty and the learner won't run until 8 new episodes arrive. Track A has no **historical backfill from existing D1 `pwa`/`voice` episodes** and no **manual seed/paste/voice-sample onboarding**.
2. **Multi-Language Style Separation (`ar_en` vs. `en` vs. `de`):** Cramming Egyptian Arabic + English code-switching rules and pure technical English rules into a single `<= 1,600` char `style_dna_md` causes cross-language bleed (e.g., Arabic cadence bleeding into pure English technical replies, or vice versa). Exemplars and DNA traits must be cleanly partitioned by language (`ar_en` vs `en`), selected deterministically on the hot path via Arabic Unicode script detection (`/[\u0600-\u06FF]/`).
3. **User Feedback Loop ("Too Much / Not Like Me"):** No quick inline thumbs-down / "tone this down" feedback path that turns user corrections directly into Contrastive Anti-Patterns in `manual_overrides_md`.

---

## 4. Simplifications & Over-Engineering Cuts (YAGNI)

| Track A Feature | Verdict | Why Cut / Simplify |
| :--- | :---: | :--- |
| **`register` 4-bucket taxonomy (`conversational`, `technical_discussion`, `brainstorming`, `feedback`)** | ✂️ **CUT** | Unimplementable in `<1ms` SQL without a query-time classifier; impossible at IDE `SessionStart`. Replace with deterministic **language partitioning** (`ar_en` vs `en`) + `channel_scope` (`personal` vs `ide_safe`). |
| **3-level `intensity` (`subtle \| balanced \| close_twin`)** | ✂️ **SIMPLIFY** | `arXiv:2604.24698` shows high-intensity persona pushing causes stereotyping/caricature. Use simple **ON / OFF** + optional **Subtle / Natural** (2 states max). |
| **Reusing `pending_diffs` table for `review_in_inbox`** | ✂️ **CUT** | Breaks `src/consolidate.ts` and `public/app.js`. Use a `status` column (`'proposed' \| 'active' \| 'superseded' \| 'rejected'`) directly on `style_profile_versions`! |
| **Duplicating `communication_style` inside `memory_recall` MCP payload** | ✂️ **CUT** | Causes double-injection (+1,200 tokens) when `SessionStart` already injected it. Return style in `memory_recall` ONLY if `include_style: true` is explicitly passed (or via a lightweight `style_get` / `style_toggle`). |
| **Persisting raw IDE turns into main `episodes` table** | ✂️ **REPLACE** | Causes duplicate flooding, secret/PII leakage into GitHub Vault, and `episodes` table pollution. Instead, store a **small, capped, hash-deduplicated rolling ring buffer** (e.g., `style_sample_buffer`, max 40 scrubbed conversational snippets, zero raw code/URLs, excluded from GitHub `episodes` deltas) — OR strictly tag source provenance (`source_kind = 'human_utterance'`) with per-turn SHA-256 deduplication! |

---

## 5. Concrete Must-Have Improvements (Prioritized)

### P0 — Blockers (Must Be Solved Before Writing a Single Line of Code)
1. **Fix Episode Provenance & Anti-Contamination Filter:** Never query `episodes WHERE role = 'user'` blindly. Require `archived = 0`, `privacy_tier = 'assistant_safe'`, `channel IN ('pwa', 'voice')` (excluding `src/mcp.ts` `memory_remember` rows!), strip `[Attached: ...]` suffixes, reject synthetic `"Analyze the attached file(s):"` prompts, and route IDE user utterances through a dedicated **SHA-256 deduplicated, code-stripped buffer** (fixing `tools/opencode_plugin.js` overlapping slice re-sends!).
2. **Isolate Cron Budget & Protect GitHub Backups:** Wrap each stage in `src/index.ts:scheduled()` (`consolidate`, `styleLearn`, `githubSync`) in independent `try/catch`; enforce a **time-budget guard** (skip style learning on any tick where consolidation ran LLM calls—run style learning on the next 2-hour quiet tick!) so total Cron execution stays well under `30s` `waitUntil` and `10ms` CPU.
3. **Default `channels.mcpIde = false` (Opt-In) & Honor `arXiv:2605.24941`:** Per the MEMDRIFT paper, do NOT enable conversational style injection in coding IDEs by default; make it an explicit opt-in with a strict `ide_safe` exemplar flag so personal/health PWA snippets never leak into coding IDEs.
4. **Decouple Style Review From `pending_diffs`:** Store proposed updates as `status = 'proposed'` rows in `style_profile_versions` (with 1-click Approve / Reject / Rollback) instead of corrupting `pending_diffs` / `consolidate.ts`.
5. **Enforce Deterministic Token-Preservation Guard on Voice Cleaning:** After the LLM "Minimal Surface-Clean" pass, verify in `<0.5ms` JS that non-punctuation word tokens preserve `>= 88%` overlap with the raw utterance (blocking MSA substitution and DRES over-deletion). Reject and fall back if violated.
6. **Resolve Dual Schema & Full 20-Year Vault Parity:** Remove `meta_state['style_settings']` duplication (single source of truth in `style_profile`), add SQL `CHECK` constraints + `BEFORE DELETE` trigger on `style_profile`, export `style_profile` / `style_exemplars` / `style_versions` into `deltas/*.jsonl` (plus `STYLE_PROFILE.md`), update `syncDelta` dirty-check, and update `tools/rebuild_from_git.py`.

### P1 — High-Value Reliability & UX Upgrades
7. **Language-Partitioned Style Profile (`ar_en` vs. `en`):** Split `style_dna_md` and `style_exemplars` cleanly into Egyptian-Arabic/Code-Switched (`ar_en`) and Pure English (`en`) sections, selecting the matching exemplar set deterministically on the hot path via Arabic script detection (`/[\u0600-\u06FF]/`).
8. **Explicit Precedence & Channel-Specific Prompt Templates:** State clearly inside `<communication_style>` that `<top_rules>` and IDE formatting directives (`<div dir="rtl">`, `الخلاصة`) override style freedom; provide a separate **spoken-audio template** for `POST /api/live/context` (no formatting prose, aligned with Top Rule #16).
9. **ASI06 Prompt-Injection Hardening:** Escape all XML delimiters (`</communication_style>`, `<top_rules>`, `<recalled_memory>`, `<reply>`, `<facts>`, `<memory_ops>`), wrap exemplars in `<style_exemplars trust="untrusted_voice_reference_only">`, and default `auto_apply_mode` to **`'review'`** (or require `>= 3` distinct days of evidence before auto-applying, with a diff-size cap of `<= 25%` per update).
10. **Honor Top Rule #10 (User Model Sovereignty):** Add an explicit **"Style Learner Model"** selector in Settings (defaulting to the user's configured provider/model or requiring explicit selection, never silently hardcoding a model behind the user's back).

### P2 — Polish & Continuous Quality
11. **Cold-Start Onboarding:** Add 1-click **"Bootstrap from Past PWA/Voice Chats"** + **"Paste / Record Seed Samples"** so Day-1 users don't stare at an empty Style DNA card waiting for 8 new chats.
12. **Inline Style Feedback Loop:** Add a 1-tap **"Too much / Off-voice"** feedback button on PWA assistant messages that records a Contrastive Anti-Pattern directly into `manual_overrides_md`.
13. **Quantitative Evaluation Suite:** Expand Track A's 5-prompt eyeball test to include automated regression assertions for: MSA-drift token ratio, `<reply>`/`<facts>` JSON parse reliability across providers, and zero tool-call argument drift on a mini coding-tool benchmark.

---

### Summary
Track A's blueprint scores **54/100 (REVISE)** because it carries **6 concrete codebase/platform bugs**—most critically `src/mcp.ts:430-440` poisoning `role='user'` episodes with AI-written canonical English, `pending_diffs` approval corrupting `facts`, `30s` `waitUntil` / `10ms` CPU Cron collisions threatening GitHub backups, OpenCode duplicate episode flooding (`tools/opencode_plugin.js:108`), and broken disaster-recovery rebuilds in `tools/rebuild_from_git.py`—alongside misrepresented citations (`arXiv:2509.14543`, `2604.24698`, `2605.24941`, uncited `DRES`), an unguarded LLM voice-cleaner prone to Egyptian-to-MSA dialect erasure, and missing P0 essentials (deterministic token-preservation guard, `ar_en`/`en` language partitioning, `mcpIde: false` default, cold-start onboarding, and user-controlled learner model selection).
