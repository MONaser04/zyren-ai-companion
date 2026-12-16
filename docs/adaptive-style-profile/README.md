# ŽYREN AI Companion — Adaptive Personal Style Profile (Research & Planning Dossier)

> **Status:** Complete Double-Blind Research, Adversarial Critique & Unified Blueprint (`v1.0-RC`)
> **Production Code Status:** **ZERO edits made to `src/`, `public/`, `migrations/`, or `tools/`** — awaiting user approval to implement.
> **Date:** December 16, 2026

---

## What Is Inside This Folder?

This folder contains the complete, transparent record of our **4-Track Double-Blind Research & Critique Protocol** investigating how to make **`ŽYREN AI Companion`** learn and mirror the user's authentic conversational voice (from raw voice-to-text transcripts and daily chats) across **every AI model and connected IDE (`Antigravity`, `OpenCode`, `Claude Code`)** without forcing rigid formatting, without copying ASR transcript noise, and at **`$0/month`**.

| File | Description |
| :--- | :--- |
| [`00-requirements-and-protocol.md`](00-requirements-and-protocol.md) | Exact user requirements, voice-transcript formatting rule, and the 4-track Double-Blind protocol definition. |
| [`01-track-a-research-and-plan.md`](01-track-a-research-and-plan.md) | **Track A:** Lead Architect's independent research and initial architectural plan (unedited). |
| [`02-critic-a-blind-review.md`](02-critic-a-blind-review.md) | **Critic A:** Hostile clean-slate audit of Track A (**Score: 54/100 — REVISE**; caught 6 real codebase bugs & 4 citation distortions). |
| [`03-track-b-blind-research-and-plan.md`](03-track-b-blind-research-and-plan.md) | **Track B:** Completely independent blind researcher's parallel plan (zero exposure to Track A; invented `style_intake` & Contrastive Pairs). |
| [`04-critic-b-blind-review.md`](04-critic-b-blind-review.md) | **Critic B:** Independent blind audit spawned directly by Track B (**PASS WITH REQUIRED FIXES**; caught 9 bugs & 1 wrong arXiv ID). |
| [`05-head-to-head-comparison-and-verdict.md`](05-head-to-head-comparison-and-verdict.md) | **Final Synthesis:** Objective head-to-head comparison, the 5 fatal codebase traps caught by BOTH critics, and the unified **v1.0-RC Blueprint** ready for execution. |
| [`references.md`](references.md) | **Verified Bibliography:** `30` deduplicated, independently fact-checked December 2026 papers & official specs. |

---

## Executive Takeaway (10-Second Summary)

- **Are prompt-only skills like Gemini's *"Match My Writing Style"* enough?** **No** (`arXiv:2509.14543`, `2509.19163`, `2607.28818`) — they flatten informal speech, ignore Egyptian Arabic + English code-switching, don't learn daily, and aren't portable across models/IDEs.
- **Should we fine-tune / LoRA?** **No** (`arXiv:2607.29238`, `2409.04574`) — breaks `$0/month` serverless architecture and model/IDE portability.
- **What is the winning `v1.0-RC` architecture?** A **3-table Zero-Delete Hexagonal Style Engine** (`style_profiles` + `style_exemplars` + `style_intake` + `meta_state` config) featuring:
  1. **Language-partitioned Style Blueprint** (`ar_en` & `en`) + **Contrastive Pairs** (`[Avoid generic AI]` -> `[My voice]`) + **user-locked fields** (`manual_overrides_md`).
  2. **Deterministic Word-Preservation Diff Guard (`>= 80%`)** during ASR punctuation cleanup so Egyptian dialect is NEVER silently erased into robotic MSA.
  3. **Hard Formatting Freedom & Technical Firewall** + **Coding IDE Opt-In (`ideHooks: false` default)** per `MEMDRIFT` (`arXiv:2605.24941`).
  4. **Dedicated 2nd Daily Cron Trigger** (`"15 3 * * *"`) using ONLY the user's chosen model (never hardcoded!) + `channel IN ('pwa', 'voice')` firewall + 1-click **ON/OFF**, manual editing, **"Test My Voice"** A/B preview, and full 20-year GitHub Vault recovery parity.
