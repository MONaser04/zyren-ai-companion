# Adaptive Personal Style Profile — Requirements & Double-Blind Protocol

> **Status:** Research, Planning & Adversarial Review Phase (**ZERO production code changes made yet**).
> **Target Repository:** `ŽYREN AI Companion` (`d:\PROJECTS\zyren-companion`)
> **Date:** December 16, 2026

---

## 1. User Requirements (Verbatim Intent)

1. **Authentic Conversational Voice Imitation (Beyond Surface Skills):**
   - Teach `ŽYREN AI Companion` to speak in the user's real personal conversational style (tone, phrasing, word choice, cadence, bilingual/dialectal spirit) — substantially deeper and truer than superficial built-in web skills such as Gemini's *"Match My Writing Style"*.
2. **Voice-Transcript Hygiene Without Forced Formatting:**
   - The user frequently communicates via **voice recordings transcribed to text** (lacking punctuation, quotation marks, and structured breaks).
   - **Critical Constraint:** Do **NOT** force a rigid formatting template on the AI, and do **NOT** copy the broken formatting/punctuation artifacts of raw voice transcripts. Let the AI format responses naturally and cleanly in its own organized way, while making **the way it speaks** match the user's own voice.
3. **Platform-Native & 100% Model/IDE-Agnostic:**
   - Must live inside **`ŽYREN AI Companion`** itself so **any model** selected in the PWA/Live Voice AND **any connected IDE/agent** (`Antigravity`, `OpenCode`, `Claude Code`, future harnesses) automatically inherits the style profile.
4. **Full User Sovereignty + Continuous Daily Learning:**
   - **Instant ON / OFF Toggle** at any time.
   - **Manual Inspection & Editing** of the style profile at any time.
   - **Automatic Daily / Periodic Sync & Learning** that refines the style profile continuously from real user conversations without polluting it with transcript noise or AI-generated text.
5. **Hard Platform Constraints:**
   - `$0/month` free tier (Cloudflare Workers Free `10ms` CPU, D1 Free `500 MB` / `100k` writes/day, Workers AI Free `10k Neurons/day`, zero credit card).
   - Strict compliance with existing **OWASP `ASI06:2026`** anti-poisoning and **Zero-Delete Archive Shield** policies.

---

## 2. Double-Blind Adversarial Research Protocol

To eliminate confirmation bias and single-perspective blind spots, this dossier executes **four independent tracks** before any code is written:

| Track | Role | Isolation Boundary | Output File |
| :--- | :--- | :--- | :--- |
| **Track A** | Lead Architect Research & Plan | Full Dec 2026 SOTA search + codebase inspection | [`01-track-a-research-and-plan.md`](01-track-a-research-and-plan.md) |
| **Critic A** | Blind Hostile Auditor of Track A | Clean-slate subagent; reviews Track A + live web fact-check | [`02-critic-a-blind-review.md`](02-critic-a-blind-review.md) |
| **Track B** | Blind Independent Researcher | Runs in parallel from raw user requirements ONLY (zero hints from Track A) | [`03-track-b-blind-research-and-plan.md`](03-track-b-blind-research-and-plan.md) |
| **Critic B** | Blind Hostile Auditor of Track B | Spawned directly by Track B in a clean-slate subagent to red-team Track B | [`04-critic-b-blind-review.md`](04-critic-b-blind-review.md) |
| **Synthesis** | Head-to-Head Comparison & Final Verdict | Objective side-by-side matrix + unified recommendation | [`05-head-to-head-comparison-and-verdict.md`](05-head-to-head-comparison-and-verdict.md) |
