# Critic B — Unedited Blind Adversarial Audit of Track B

> **Auditor:** Critic B (Spawned Independently by Track B — Saved Verbatim & Unedited)
> **Target Reviewed:** [`03-track-b-blind-research-and-plan.md`](03-track-b-blind-research-and-plan.md) against `d:\PROJECTS\zyren-companion` codebase and official December 2026 specs
> **Date:** December 16, 2026

---

## 1. Overall Verdict: **`PASS WITH REQUIRED FIXES`**

Track B's core thesis — a hexagonal, model-agnostic **4-Layer Decoupled Voice Architecture** (operationalized style-eliciting blueprint + orthographically cleaned user exemplars with contrastive pairs + hardcoded formatting-ownership guardrail + multi-scope controls) — is directionally sound and well-matched to the user's constraints ($0/mo Cloudflare Workers Free, strict model-agnosticism, ASR transcript hygiene, Zero-Delete).

However, independent inspection of `d:\PROJECTS\zyren-companion`, official Cloudflare / Claude Code / MCP specs, and every cited paper uncovered **9 Critical/High-Severity defects** (including two direct codebase breakages that would silently poison the user's style profile and `facts` table on Day 1, a non-functional Claude Code hook, a CF Workers Free 10ms Cron CPU / 50-query collision, a watermark starvation deadlock, an OWASP `ASI06:2026` persistence vector, and a violation of the user's exclusive model-control rule) plus **1 false arXiv citation** and **3 citation overclaims**. All fixes below are concrete and must be patched into the plan before implementation.

---

## 2. Verified Citation Audit

| Citation in Track B | Verification Status | Exact Finding / Required Correction |
| :--- | :---: | :--- |
| **Rivera-Soto et al. (EMNLP 2021), LUAR, `arXiv:2005.14714`** | **WRONG arXiv ID + Orphan Ref** | **`arXiv:2005.14714` is NOT LUAR.** It is *"The Importance of Suppressing Domain Style in Authorship Analysis"* by Sebastian Bischoff et al. (May 2020). LUAR (*Learning Universal Authorship Representations*, Rivera-Soto et al.) was published in EMNLP 2021 (`aclanthology.org/2021.emnlp-main.70/`, pp. 913–919) with **no independent arXiv preprint** (related follow-up: `arXiv:2308.11490`). |
| **Shaib et al. (`arXiv:2509.19163`, COLM) — *"Measuring AI 'Slop' in Text"*** | **VERIFIED PAPER / OVERCLAIMED** | Paper, authors, venue, and ID are real. **Overclaim:** `2509.19163` taxonomizes and measures AI slop; it does **not** empirically prove contrastive negative prompts eliminate RLHF slop. Reword as an architectural design hypothesis to validate via A/B testing. |
| **Shumailov et al. (*Nature* 2024 / `arXiv:2305.17493`) & Alemohammad et al. (ICLR 2024 / `arXiv:2307.01850`)** | **VERIFIED PAPERS / ANALOGY OVERSTATED** | Both study *parameter/weight-level recursive training*, not in-context prompt re-summarization. Frame accurately as theoretical motivation for preventing autophagous recursive drift. |
| **Kim & Jurgens (`arXiv:2606.05716`, ACL 2026 Findings) & Patel et al. (`arXiv:2305.12696`, EMNLP 2023)** | **VERIFIED PAPERS / SCOPE NUANCE** | Both train dedicated style embedding encoders/decoders; Track B uses single-shot LLM extraction. State clearly that they *motivate* operationalized behavioral directives over vague adjectives. |
| **All other citations** (`2607.29238`, `2509.14543`, `2502.09597`, `2412.00804`, `2409.04574`, `2407.11016`, `2406.18120`, `2404.05970`, `2402.10962`, `2311.09180`, `2304.11406`, OWASP `ASI06:2026`, MCP `2025-03-26`, CF Limits) | **VERIFIED ACCURATE** | Confirmed titles, authors, venues, arXiv IDs, and core claims. |

---

## 3. Critical & High-Severity Findings

### C1. CRITICAL — Silent Self-Poisoning Bug: `memory_remember` MCP Episodes Are Stored With `role = 'user'`
- In `src/mcp.ts:430-440`, every `memory_remember` call writes `role: "user"`, `channel: "mcp"`, `content: factText` (AI-authored canonical English prose!). Also `src/index.ts:700/859` & `src/memory.ts:1001-1004` insert synthetic attachment boilerplate with `role = 'user'`.
- **Fix:** Enforce **`AND channel IN ('pwa', 'voice')`** inside the `episodes` SQL firewall; reject `/^Analyze the attached file\(s\):/i` and strip trailing `\n\[Attached: [^\]]+\]$`.

### C2. CRITICAL — `diff_approval` Mode Breaks `pending_diffs` & Corrupts the `facts` Table
- `src/consolidate.ts:226-286` (`applyPendingDiffDecision`) unconditionally inserts every approved `pending_diffs` row into `facts` and `living_profile`.
- **Fix:** Decouple style approvals completely from `pending_diffs`. Query `style_profiles WHERE status = 'draft' AND archived = 0` and resolve via dedicated `POST /api/style/drafts/:id/approve` & `.../reject`.

### C3. CRITICAL — Broken Claude Code Anti-Drift Hook (`PreCompact` Cannot Inject Context)
- `PreCompact` fires BEFORE compaction and cannot inject `additionalContext` that survives compaction.
- **Fix:** Use Claude Code's **`SessionStart` hook with matcher `"startup|resume|compact"`** instead.

### C4. CRITICAL — Cloudflare Workers Free `10ms` CPU & `50` D1-Query Limit Collision Inside Shared 2-Hour Cron
- Running `runDailyStyleSync()` inside the existing 2-hour `scheduled()` Cron alongside `decryptSettingsVault()`, `runConsolidationPass()`, and `GitHubVaultExporter.syncDelta()` risks breaching both `10ms` CPU and `50` D1 queries/invocation.
- **Fix:** Add a **dedicated 2nd Cron Trigger** in `wrangler.toml` (e.g., `crons = ["0 */2 * * *", "15 3 * * *"]`), dispatch on `controller.cron`, and wrap multi-row style writes in `db.batch()`.

### C5. HIGH — Violation of User's Exclusive Model-Control Rule + Workers AI Free Neuron Exhaustion Trap
- Hardcoding `gemini-2.5-flash -> groq -> Workers AI` violates the user's exclusive model-control rule and risks burning the `10,000` Neurons/day Free cap shared with `@cf/baai/bge-m3`.
- **Fix:** Strictly use the user-chosen `sync_provider_id`/`sync_model` (or active `syncedSettings` model); never silently pick a hardcoded model or burn Workers AI Neurons.

### C6. HIGH — OWASP `ASI06:2026` Persistence Surface via MCP `style_update`, Incomplete XML Escaping & Unscrubbed `raw_excerpt`
- Live MCP `style_update` allows prompt-injected IDEs to poison `<user_voice_style>` permanently.
- Stripping only `</user_voice_style>` misses `</zyren_companion_context>`, `<top_rules>`, `<recalled_memory>`, `<facts>`, `<memory_ops>`.
- Exporting `raw_excerpt` to GitHub can leak secrets missed by `scrubSecrets()`.
- **Fix:** Remove live mutation from MCP `style_update` (PWA-only or `'draft'` only); strip ALL XML tags (`/<\/?[a-z_][a-z0-9_-]*[^>]*>/gi`); expand `scrubSecrets()` (JWT, AWS, Stripe, Slack) across all channels; omit `raw_excerpt` from GitHub Vault exports.

### C7. HIGH — Watermark Starvation Deadlock & Batch-Level Anomaly Abort
- If 30 short replies (`"ok"`, `"yes"`) fill `LIMIT 30` and `< 6` qualify, advancing nothing deadlocks daily sync permanently! Also a single pasted log shouldn't abort 19 valid turns.
- **Fix:** Advance watermark / mark pure-noise `style_intake` rows `consumed = 1` when `rawFetched >= 30` or rows exceed 48h; use per-utterance `rejected_indices` instead of batch-level abort.

### C8. HIGH — Orthographic Restoration Over-Polishing (MSA Homogenization) & Arabic Tokenization Underestimate
- LLMs silently elevate Egyptian Arabic (`يعني بصراحة ده مش منطقي`) into stiff MSA unless blocked.
- Mixed Arabic-English tokenizes at **~1.6–2.2 chars/token**, making 2,200 chars actually **~850–1,200 tokens** (risking `<reply>/<facts>` breakage on open-weight models).
- `SYSTEM_PROMPT` (`"Always reply warmly, concisely..."`) fights `<user_voice_style>`.
- **Fix:** Add a **Deterministic Word-Preservation Guard** (`>= 75–80%` non-punctuation word overlap; reject MSA rewrites!); tighten compiled cap to **`<= 1,400 chars`** with **2** micro-exemplars and Arabic-aware token metering (`latinChars / 4 + nonLatinChars / 1.8`); soften generic `"warmly"` phrasing when style is active; require Canonical English JSON inside `<facts>`/`<memory_ops>` with voice applied ONLY inside `<reply>`.

### C9. HIGH — Instant ON/OFF Toggle Propagation Gaps Across Active Sessions
- Active Antigravity/Claude Code/Live Voice/MCP sessions retain Turn-0 context after toggling OFF in PWA.
- **Fix:** Return an explicit in-session override directive from MCP `style_toggle(enabled=false)` (and compiled block on `enabled=true`), add `ETag`/30s TTL invalidation in `tools/opencode_plugin.js`, and display a `"Reconnect Live to apply style change"` pill in PWA Live Voice.

---

## 4. Medium / Low-Severity Findings & Simplifications

1. **Dynamic vs. Pre-Compiled Exemplars:** Store ONLY Layer 1 + Layer 3 in `compiled_prompt`; append 2 script-matched exemplars at runtime (at `SessionStart`, pick a script-balanced pair: 1 `ar_en_mixed` + 1 `en`).
2. **IDE `style_intake` Tag Pollution:** Strip ALL `<TAG>...</TAG>` blocks and `/command` turns in `tools/harness_sync.mjs` before staging.
3. **Anti-Caricature:** Rename `strong` -> `expressive`; ban raw catchphrase lists without frequency caps.
4. **Cold-Start Day-1 Bootstrap:** Sample `ORDER BY ts DESC LIMIT 60` (most recent, not oldest!) on initial bootstrap + 1-click **"Bootstrap from History"**.
5. **Simplify MCP & Schema:** Defer MCP Resources (`resources/list`); store `style_config` JSON in `meta_state` (3 tables total instead of 4).
6. **Strict CSP (`style-src 'self'`) & Ephemeral Preview:** Use CSS classes/`<progress>` (no inline `style=`), and ensure `POST /api/style/preview` NEVER writes to `episodes` or `facts`.
7. **Quantitative Blind Evaluation:** >=10 held-out prompts across >=3 model families with hard pass gates (`>=70%` blind authenticity win-rate, `0%` code/XML degradation).
