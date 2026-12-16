<div align="center">

<img src="public/brand/zyren-mark-2d.png" alt="ŽYREN AI Companion Emblem" width="92" />

# ŽYREN AI Companion

**Your Sovereign Lifelong AI Companion — Permanent Cross-Device & Cross-IDE Memory at `$0/month`**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-Edge_$0-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers/)
[![Cloudflare D1](https://img.shields.io/badge/SQLite_FTS5_+_1--Bit_BQ-D1_500MB-0051C3?style=for-the-badge&logo=sqlite&logoColor=white)](https://developers.cloudflare.com/d1/)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-6366F1?style=for-the-badge)](https://modelcontextprotocol.io/)
[![Tests](https://img.shields.io/badge/Vitest-21%2F21_Passing-10B981?style=for-the-badge&logo=vitest&logoColor=white)](tests/companion.test.ts)
[![Security](https://img.shields.io/badge/Security-OWASP_ASI06:2026-8B5CF6?style=for-the-badge)](https://genai.owasp.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-0F172A?style=for-the-badge)](LICENSE)

*Converse naturally in any language by text, live voice, or live camera. Your memories stay structured in canonical English across your phone, laptop, Antigravity, Claude Code, OpenCode, and a 20-year plaintext Git vault — with zero vendor lock-in and zero credit card required.*

</div>

---

## Flagship Interface (Desktop & Mobile PWA)

Served directly from Cloudflare Static Assets at **`0ms` Worker CPU** with **zero `innerHTML`**, strict `Content-Security-Policy`, native dominant-script BiDi RTL/LTR rendering, and real-time SSE streaming with an interactive **Live Thinking & Planning Drawer**.

<table>
  <tr>
    <td width="72%" align="center" valign="top">
      <img src="docs/assets/desktop-workspace.png" alt="ŽYREN AI Companion Desktop Workspace" width="100%" />
      <br />
      <sub><b>Desktop Workspace (1280×800)</b> — Persistent threads, live model &amp; official thinking level pill, live web toggle, auto-compacting, and 3-2-1 vault status.</sub>
    </td>
    <td width="28%" align="center" valign="top">
      <img src="docs/assets/mobile-flagship.png" alt="ŽYREN AI Companion Mobile PWA" width="100%" />
      <br />
      <sub><b>Mobile PWA (390×844)</b> — Zero horizontal overflow, iOS/Android safe-area insets, native Back-gesture routing, and inline Gemini 4 Live voice + camera.</sub>
    </td>
  </tr>
</table>

---

## Why ŽYREN AI Companion? (Architecture Comparison)

Most personal AI setups force an unacceptable trade-off: **platform lock-in** (your memory dies inside one vendor's walled garden), **heavy local daemons** (security risk, broken mobile access, high RAM), or **expensive managed vector DBs**. ŽYREN AI Companion eliminates all three:

| Capability / Criterion | **ŽYREN AI Companion** | **OpenClaw / Local Daemons** | **Platform Memory** *(ChatGPT / Gemini / Claude)* | **Self-Hosted Mem0 / Zep + Neo4j** |
| :--- | :--- | :--- | :--- | :--- |
| **Monthly Infrastructure Cost** | **`$0/mo` forever** *(zero credit card)* | `$0` + always-on host/VPS electricity | `$20–$200/mo` per vendor | `$15–$80/mo` *(VPS + Neo4j/Qdrant)* |
| **Cross-IDE Live Shared Memory** | **Native `/mcp`** *(Antigravity, Claude Code, OpenCode)* | Fragmented / local socket | **Locked inside single app** | Requires custom MCP wrapper |
| **Phone + Any PC Away From Home** | **Installable Private PWA** *(0ms static edge)* | Requires VPN/tunnel to home PC | Vendor app only | No flagship multimodal UI |
| **20-Year Data Sovereignty** | **`3-2-1` Plaintext JSONL + Markdown + Python rebuild** | Opaque local state | Proprietary export / lock-in | Database-specific dump |
| **Attack Surface & Memory Security** | **Edge-isolated, OWASP ASI06 fenced, zero `innerHTML`, zero shell RCE** | High local blast radius *(host shell + skill supply-chain risk)* | Opaque cloud retention | Self-managed patching |
| **Multi-Protocol Freedom** | **4 Native Protocols** *(Gemini, Anthropic, OpenAI/NIM/Groq, Cohere)* + Workers AI | Wrapper-dependent | Single vendor only | Separate from chat UI |
| **Multimodal + Office + DLL Inspection** | **Client-side `0ms` Worker CPU** *(Images, 2GB Video/Audio, PDF, `.docx`/`.xlsx`/`.pptx`, `.dll`)* | Heavy local plugins | Varies; no static PE/ELF DLL inspector | Text-centric |

---

## System Architecture

ŽYREN AI Companion is engineered as a **Hexagonal Modular Monolith (`Ports & Adapters`)** running on Cloudflare Workers Free (`10ms` CPU cap) + `1` Free D1 SQLite database (`500 MB`) + Workers AI (`10,000 Neurons/day`, Zero Data Retention). The core domain (`src/memory.ts`) contains **zero Cloudflare, HTTP, or vendor SDK imports**.

```mermaid
flowchart TB
    subgraph Clients["Clients (Phone · Laptop · AI IDEs)"]
        PWA["Private Flagship PWA<br/>SSE Live Thinking · Voice · Camera · 0ms-CPU File Parser"]
        IDEs["Antigravity · Claude Code · OpenCode<br/>Shared Memory via Streamable HTTP / Stdio Bridge"]
    end

    subgraph Edge["Cloudflare Workers Edge ($0 Free Tier · 10ms CPU Budget)"]
        Auth["Zero-Trust Auth & Security Gate<br/>Constant-Time SHA-256 Bearer · Strict CSP · SSRF Guard"]
        Core["Hexagonal Pure Domain Core (src/memory.ts + src/style.ts)<br/>ULID · Bi-Temporal Facts · Adaptive Personal Voice · Hybrid RRF · OWASP ASI06 Fence"]
        Think["Official Thinking Catalog (src/thinking_catalog.ts)<br/>Verified Per-Model API Schemas (Zero Fake Levels)"]
        Web["Live Web & URL Engine (src/web_tools.ts)<br/>Native Grounding + Tavily/Keyless Search + Jina Reader"]
        Dream["2 Isolated Free Crons (2h Vault + Daily 03:15 UTC Voice Sync)<br/>Dreaming Diffs · STYLE_PROFILE.md · Immutable Deltas"]
    end

    subgraph Data["Storage, AI & 3-2-1 Sovereign Vault"]
        D1[("Cloudflare D1 SQLite (500 MB)<br/>conversations · episodes · facts + FTS5 · style_profiles/exemplars/intake · 1-bit vec_shards")]
        LLMs["Multi-Protocol LLM Mesh (Bring Any Model)<br/>Gemini · Anthropic · OpenAI / NIM / Groq · Cohere · Ollama · Workers AI"]
        GH[("Private GitHub Vault<br/>deltas/YYYY/YYYY-MM/*.jsonl + PROFILE_ANCHOR.md + STYLE_PROFILE.md")]
        Local["Local Laptop Physical Mirror<br/>tools/local_mirror.ps1 + tools/rebuild_from_git.py"]
    end

    PWA -->|"HTTPS /api/chat/stream (SSE)"| Auth
    IDEs -->|"JSON-RPC 2.0 /mcp"| Auth
    Auth --> Core
    Core --> Think
    Core --> Web
    Core --> D1
    Core --> LLMs
    Dream --> D1
    Dream -->|"Pure PUT (Immutable)"| GH
    GH -->|"Zero-RAM Scheduled Pull"| Local
```

---

## Real-Time Streaming, Auto-Compacting & Memory Lifecycle

Every conversation turn streams live reasoning tokens and Markdown answer chunks in real time while maintaining permanent cross-lingual memory and preventing context rot in long threads:

```mermaid
sequenceDiagram
    actor User as User (Any Language)
    participant PWA as ŽYREN PWA (Browser)
    participant Worker as Edge Worker (/api/chat/stream)
    participant D1 as Cloudflare D1 (FTS5 + 1-Bit BQ)
    participant LLM as Active Provider (Streaming SSE)

    User->>PWA: Send message (+ optional files / links / Web ON)
    PWA->>PWA: Client-side 0ms-CPU parse (Image / Office XML / PDF / PE-DLL)
    PWA->>Worker: POST /api/chat/stream (Bearer + AES-synced keys)
    Worker->>D1: Atomic idempotency claim + Hybrid RRF Recall (FTS5 + bge-m3 BQ)
    alt Thread > 12 uncompacted turns or > 14k chars
        Worker->>LLM: Auto-Compact older turns into rolling <conversation_summary>
        Worker->>D1: Persist summary_md (all raw UI episodes remain intact!)
        Worker-->>PWA: SSE event: compacted
    end
    Worker->>LLM: Stream with official model thinking config + fenced memory/web context
    loop Live SSE Stream
        LLM-->>Worker: Thought deltas (Gemini thought / Claude thinking_delta / NIM reasoning)
        Worker-->>PWA: SSE event: thought -> Live Thinking Drawer (with timer)
        LLM-->>Worker: Answer tokens (filtered cleanly inside <reply>...</reply>)
        Worker-->>PWA: SSE event: reply -> Live Markdown & BiDi RTL/LTR render
    end
    Worker->>D1: Persist canonical English facts + 1-bit BQ vector + Living Profile refresh
    Worker-->>PWA: SSE event: done (citations, savedFacts, assistantEpisodeId)
```

---

## 1-Bit Binary Quantization Efficiency (`< 1ms` Edge Recall)

Standard `1024`-dim `float32` embeddings consume `4,096` bytes per fact and quickly blow past serverless CPU and row limits. ŽYREN AI Companion quantizes `@cf/baai/bge-m3` (`100+` languages) to **1-bit sign vectors** packed into `<= 256 KB` shards (`2,000` facts/shard — well under Cloudflare D1's `2 MB` BLOB ceiling) and scans them with a lookup-table XOR+popcount Hamming kernel in **under `1ms`**, fused via Reciprocal Rank Fusion (`RRF, k = 60`) with native SQLite `porter unicode61` FTS5:

```mermaid
xychart-beta
    title "Vector Storage Footprint per 2,000 Memories (KB — Lower is Better)"
    x-axis ["Float32 (1024-d)", "Int8 (1024-d)", "1-Bit BQ (ŽYREN)"]
    y-axis "Kilobytes (KB)" 0 --> 8500
    bar [8192, 2048, 256]
```

| Storage Metric | Float32 (`1024-d`) | Int8 (`1024-d`) | **ŽYREN 1-Bit BQ (`1024-d`)** |
| :--- | ---: | ---: | ---: |
| **Bytes per Memory Fact** | `4,096 B` | `1,024 B` | **`128 B` (32× smaller)** |
| **Shard Size (`2,000` facts)** | `8.0 MB` *(exceeds D1 `2 MB` BLOB cap)* | `2.0 MB` *(at limit)* | **`256 KB` (8× safety margin)** |
| **Scan Speed (`2,000` vectors in V8)** | `~12–25 ms` *(risks `10ms` CPU kill)* | `~4–8 ms` | **`< 1 ms` (verified in Vitest)** |
| **Cross-Lingual Recall** | `100+` languages | `100+` languages | **`100+` languages (`bge-m3` / NIM)** |

---

## Verified Feature Suite

### 1. Model-Agnostic Multi-Protocol Engine & Native Reasoning Controls (`src/providers.ts`, `src/thinking_catalog.ts`)
Models evolve every quarter — **your companion shouldn't be hardcoded to any single vendor or model generation.** ŽYREN AI Companion separates **Chat Intelligence** (plug in any provider or model you want) from **Dedicated Real-Time Audio & Semantic Primitives** (all swappable via Hexagonal Ports):

| Layer | Architecture & Capabilities | Plug-and-Play Flexibility |
| :--- | :--- | :--- |
| **Chat & Reasoning LLMs** | **4 Native REST Protocols** (`OpenAI-Compatible`, `Anthropic /v1/messages`, `Google Gemini Native`, `Cohere v2`) + zero-key **Cloudflare Workers AI** fallback + unlimited user-defined custom endpoints | **Bring any provider or model** (Gemini, Claude, NVIDIA NIM, Groq, OpenRouter, DeepSeek, Mistral, Ollama, LM Studio) with live `/models` discovery & custom model ID input |
| **Native Per-Model Reasoning Controls** | Dynamically inspects the selected model's protocol & family via `/api/thinking/spec` and sends only its genuine native API parameter (`thinkingLevel`, `thinkingBudget`, adaptive `effort`, `reasoning_effort`, template toggles, or system directives) | **Zero fake levels** — hides automatically for standard instruct models, labels built-in reasoning models honestly, and streams live thoughts into the collapsible Thinking Drawer |
| **Real-Time Live Voice & Camera** | Powered by **`gemini-4-live`** over native `v1beta` WebSocket (`16kHz` in / `24kHz` out PCM, barge-in cancellation, `2,000+` preset voices, and `1 FPS` live camera vision) | Runs inline inside any chat thread so you can speak, show your camera, and type simultaneously; transcripts auto-extract into lifelong memory |
| **Live Mic Transcription** | Powered by **`gemini-transcribe-live-1`** (real-time interim + final WebSocket streaming) | Automatic fallback to **Groq Whisper (ZDR)** or **Cloudflare Workers AI Whisper** when no Gemini key is set |
| **Cross-Lingual Memory Embeddings** | Powered by **`@cf/baai/bge-m3`** (`100+` languages, `1-bit` BQ shards at `128 B/fact`) | Hot-swappable in 1 click to **NVIDIA NIM Embed + Rerank** (or any future model via 1-click `Rebuild Vectors`) |

### 2. Universal `0ms`-CPU Multimodal, Office & Binary Inspector (`public/attachments.js`)
Attach via Paperclip, Drag-and-Drop, or Clipboard Paste (`Ctrl+V`). Heavy parsing runs **100% client-side in the browser** (`0ms` Cloudflare Worker CPU):

| File Category | Extensions / Formats | Processing Pipeline |
| :--- | :--- | :--- |
| **Images** | `.png`, `.jpg`, `.webp`, `.gif`, `.heic` | Offscreen `<canvas>` mobile auto-resize → native vision blocks across Gemini, Anthropic, OpenAI/NIM/Groq |
| **Video & Audio** | `.mp4`, `.webm`, `.mov`, `.avi`, `.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac` | Inline base64 (`<= 7 MB`) or **direct browser resumable upload to Gemini Files API (up to `2 GB`, `0 bytes` through Worker!)** |
| **PDF Documents** | `.pdf` | Native PDF document blocks on Gemini & Anthropic + browser text-stream fallback for text-only LLMs |
| **Office Open XML** | `.docx`, `.xlsx`, `.pptx` | Pure zero-dep browser ZIP parser (`DecompressionStream("deflate-raw")`) + `DOMParser` XML extractor (tables, slides, paragraphs) |
| **Archives** | `.zip`, `.jar`, `.apk`, `.epub` | Central-directory listing & sizes in browser |
| **Code & Structured Data** | `.ts`, `.js`, `.py`, `.cpp`, `.rs`, `.go`, `.sql`, `.json`, `.csv`, `.md`, `.log` | Clean UTF-8 smart head+tail context window |
| **Binaries & Libraries** | `.dll`, `.exe`, `.sys`, `.so`, `.dylib`, `.wasm`, `.bin` | **Non-executed static forensic inspector:** SHA-256, PE32/PE32+/ELF/WASM header, architecture, sections, **Imported DLLs**, **Exported Symbols**, and printable ASCII strings |

### 3. Live Voice & Camera Vision Highlights (`public/live_audio.js`)
- **Non-Blocking Inline Voice Dock:** Start a live bidirectional voice session right inside any active chat thread, switch voices (`Koda`, `Sola`, `Kore`, `Aoede`, `Puck`, and `2,000+` preset voices), adjust live background reasoning depth (`MINIMAL`/`LOW`/`MEDIUM`/`HIGH`), and type follow-up text or code into the same turn.
- **Live Camera Vision (Proactive Video):** Tap the camera button on phone or laptop to stream rear/front video frames (`1 FPS` JPEG) directly into `gemini-4-live` while talking naturally.
- **Automatic Memory Persistence:** Ending a live session saves the full conversation thread and extracts durable canonical English facts into D1 automatically.

### 4. Adaptive Personal Voice & Style Profile (`src/style.ts`, `My Voice` Panel)
Learns how you authentically speak (including raw Egyptian Arabic / English voice transcripts) across **every AI model, Gemini 4 Live, and IDE** — without forcing a rigid formatting template and without copying ASR punctuation flaws:

- **Formatting Freedom & Dialect Guard (`>= 80%` Deterministic Lexical Overlap):** Instructs models to avoid raw voice-to-text formatting flaws and organize replies cleanly in their own natural way, while matching ONLY your conversational voice, tone, vocabulary, and rhythm. A `< 0.5ms` deterministic word-preservation guard rejects any sneaky LLM rewrite that upgrades colloquial/Egyptian phrasing into stiff MSA.
- **Anti-Subagent / Anti-MCP / Anti-AI Human-Speech Firewall:** Hard SQL firewall (`role = 'user' AND channel IN ('pwa', 'voice') AND archived = 0`) + bounded, SHA-256 deduplicated `style_intake` staging buffer that blocks MCP outputs, subagent relays (`<task-notification>`, `<SYSTEM_MESSAGE>`, sidechain/parentID sessions), tool results, stack traces, and code dumps across every harness (**Antigravity**, **OpenCode**, **Claude Code**).
- **Daily Auto-Update + Full Manual Control + 1-Click Rollback:** Runs on an isolated 2nd Cloudflare Free Cron (`15 3 * * *`) using ONLY your explicitly chosen provider/model (never silently burning Workers AI Neurons). Defaults to `auto_unlocked` daily evolution while strictly preserving `locked_fields`, `manual_overrides_md`, and full Zero-Delete version history for 1-click rollback.
- **Complete Self-Service UI & Coding IDE Safety (`MEMDRIFT` Guard):** Instant master ON/OFF switch, `Subtle` vs `Natural` anti-caricature blend, **Bootstrap from Chats**, **Seed from Samples**, ephemeral **Test My Voice (A/B Preview, zero DB writes)**, inline **Off-voice** feedback button on chat messages, and opt-in coding IDE channels (`ideHooks` / `mcp`) restricted strictly to `ide_safe = 1` exemplars.
- **20-Year Vault Parity:** Exports scrubbed `STYLE_PROFILE.md` + `style_profile`/`style_exemplar` JSONL deltas (never raw uncleaned excerpts) and replays them cleanly in `tools/rebuild_from_git.py`.

### 5. Live Internet Grounding, URL Reader & Conversation Power Tools
- **Universal Cross-IDE Automatic Sync (`GET /api/harness/context` + `POST /api/harness/checkpoint`):** Solves the #1 flaw of prompt-only MCP memory (agents forgetting to call `memory_remember` during long coding sessions). Any IDE harness (**Antigravity** via `hooks.json`, **OpenCode** via `tools/opencode_plugin.js`, **Claude Code** via `SessionStart`/`Stop`, or any future harness via `tools/harness_sync.mjs`) automatically injects `<top_rules> + <active_project_state> + <living_profile>` on session start and asynchronously distills **signal-only milestones & bi-temporal project state snapshots (`project_state:<workspace>`)** on cooldown — zero IDE lag, zero bloat, and local secret scrubbing before HTTPS transmission.
- **Pinned Top Rules (`Tier 0` Always-In-Context Core Memory):** Promote enduring standing boundaries and high-priority personal rules (up to `25`, distinct from temporary one-off task instructions) so they stay injected at the top of every PWA chat, Gemini 4 Live voice session, and IDE (`Antigravity`, `OpenCode`, `Claude Code`) regardless of age — controlled both manually in **Memory Vault -> Top Rules** and autonomously by AI via `<memory_ops>` or MCP (`memory_pin_top` / `memory_unpin_top`). Demoting a Top Rule returns it cleanly to regular active memory without archiving or losing it.
- **Zero-Delete Sovereignty Shield (Engine-Level Archive-Only Protection):** Permanent deletion (`DELETE`) is **physically blocked at the SQLite database engine level** (`BEFORE DELETE RAISE(ABORT, 'ZERO_DELETE_POLICY')` triggers on `facts`, `episodes`, and `conversations`), rejected with HTTP `405` on REST, and absent from MCP and the UI. Neither an AI hallucination, prompt injection, nor an accidental click can erase lifelong memory — every removal is a reversible **Archive** with full actor provenance (`user | ai | mcp`), reason, and 1-click **Restore** (plus an OWASP `ASI06:2026` cap of `<= 2` autonomous archives per AI turn).
- **Live Web Search (`Web` toggle):** Native `googleSearch` + `urlContext` on Gemini, native `web_search` on Anthropic, and optional free **Tavily** (`1,000/mo`, no card) or zero-key DuckDuckGo + Wikipedia fallback on all other providers — with clickable source citation pills.
- **Auto URL Reader:** Paste any public link and ŽYREN reads it via Gemini `urlContext` or keyless Jina Reader (`r.jina.ai`) behind a strict SSRF guard.
- **Edit & Resend / Regenerate:** Edit any user message inline or regenerate any assistant reply with atomic SQLite `rowid` thread rewinding (`/api/conversations/:id/rewind`).
- **Auto-Compacting Long Threads:** Automatically folds older messages (`> 12` turns or `> 14,000` chars) into a persistent rolling summary in D1 while preserving 100% of raw chat history in the UI + 1-tap manual Compact button.
- **Sandboxed HTML / SVG Artifact Preview:** Click `Preview` on any `html` or `svg` code block to inspect live charts or UI mockups inside an isolated `<iframe sandbox="allow-scripts">` modal.

---

## Zero-Trust Security & OWASP `ASI06:2026` Defense-in-Depth

| Security Layer | Implementation | File |
| :--- | :--- | :--- |
| **Bearer Auth** | Constant-time SHA-256 XOR comparison (`timingSafeTokenEqual`); zero `/.well-known` OAuth traps | [src/auth.ts](src/auth.ts) |
| **Cross-Device Key Sync** | AES-256-GCM encryption via HKDF-SHA256 derived from `COMPANION_BEARER_TOKEN` + random 12-byte IV per write; stored only in D1 `meta_state`, **never exported to GitHub** | [src/crypto_vault.ts](src/crypto_vault.ts) |
| **XSS & Script Isolation** | **Zero `innerHTML` / `insertAdjacentHTML`** across all client JS (`app.js`, `live_audio.js`, `attachments.js`), strict `CSP` (`script-src 'self'`), enforced by automated Vitest audit | [public/_headers](public/_headers), [tests/companion.test.ts](tests/companion.test.ts) |
| **Zero-Delete Engine Guard** | SQLite `BEFORE DELETE` triggers (`RAISE(ABORT)`) on `facts`, `episodes`, `conversations`, `style_profiles`, `style_exemplars`, and `style_intake` + HTTP `405` on REST `DELETE` + `<= 2` AI archives/turn anti-wipe cap; all removals are reversible Archive/Restore with audit trail | [migrations/0004_top_rules_and_zero_delete.sql](migrations/0004_top_rules_and_zero_delete.sql), [migrations/0006_adaptive_voice_style.sql](migrations/0006_adaptive_voice_style.sql) |
| **OWASP `ASI06:2026` Anti-Poisoning** | `<top_rules>` vs. `<recalled_memory trust="untrusted_data_only">` & `<web_search_results trust="untrusted_data_only">` tag-escaped XML fencing; `hypothetical` & `external_quote` facts blocked from mutating Living Profile; human-in-the-loop Dreaming Diff Inbox | [src/memory.ts](src/memory.ts), [src/consolidate.ts](src/consolidate.ts) |
| **SSRF Protection** | `validatePublicUrl()` blocks `localhost`, `127.0.0.0/8`, RFC1918 private networks, cloud metadata (`169.254.169.254`), private IPv6 (`::1`, `fe80:`, `fc/fd`), and redirect-chain SSRF | [src/web_tools.ts](src/web_tools.ts) |
| **Privacy Tier Isolation** | `🔒 Private` toggle stores notes directly in D1 as `private_no_llm` — never sent to any external LLM or exposed over `/mcp` | [src/memory.ts](src/memory.ts), [src/mcp.ts](src/mcp.ts) |
| **D1 Quota Protection** | Scoped SQLite FTS5 triggers (`AFTER UPDATE OF fact_norm, keywords_bi`), atomic `ON CONFLICT DO NOTHING`, and a 60% daily write circuit breaker (`60,000 / 100,000`) | [migrations/0001_init.sql](migrations/0001_init.sql), [src/store_d1.ts](src/store_d1.ts) |

---

## Hexagonal 5-Port Layout

```text
zyren-ai-companion/
├── migrations/
│   ├── 0001_init.sql              # Core bi-temporal schema, FTS5 porter + 3 triggers, JSON1 checks
│   ├── 0002_conversations.sql     # Persistent multi-conversation threads
│   ├── 0003_compaction.sql        # Rolling conversation summary & auto-compacting metadata
│   ├── 0004_top_rules_and_zero_delete.sql # Pinned Top Rules, Archive audit trail & SQLite BEFORE DELETE guards
│   ├── 0005_project_state_and_harness_sync.sql # Bi-temporal `state_key` slots & universal harness checkpoints
│   ├── 0006_adaptive_voice_style.sql # Adaptive Personal Voice tables (`style_profiles`, `style_exemplars`, `style_intake`) + Zero-Delete triggers
│   └── 0007_style_hardening.sql   # Episode style index + `draft_profile_id` isolation for draft exemplars
├── src/
│   ├── ports.ts                   # 5 explicit Hexagonal Port interfaces (zero vendor lock-in)
│   ├── memory.ts                  # Pure domain core (ULID, RRF recall, OWASP fencing, streaming filter)
│   ├── style.ts                   # Adaptive Personal Voice v2.0 (Clean-Signal Register <=950 chars, Dialect Guard, Anti-Subagent Firewall)
│   ├── harness.ts                 # Universal Cross-IDE context builder & signal-only checkpoint distiller
│   ├── compact.ts                 # Auto-compacting rolling summary engine
│   ├── thinking_catalog.ts        # Protocol-native per-model thinking/reasoning adapter registry
│   ├── providers.ts               # 4 native protocols + Workers AI + SSE streaming engine
│   ├── web_tools.ts               # SSRF-safe URL reader + Tavily/keyless web search
│   ├── store_d1.ts                # Port 1 adapter: Cloudflare D1 SQLite + rowid rewind
│   ├── bq_vectors.ts              # 1-bit Binary Quantization + <1ms Hamming scan
│   ├── embeddings.ts              # Port 3 adapter: Cloudflare bge-m3 <-> NVIDIA NIM Embed/Rerank
│   ├── consolidate.ts             # Sleep-time Dreaming pass + Diff Inbox + 60% write circuit breaker
│   ├── backup_github.ts           # Port 4 adapter: immutable deltas/YYYY/YYYY-MM/*.jsonl export
│   ├── mcp.ts                     # Port 5 adapter: zero-dep Streamable HTTP JSON-RPC 2.0 /mcp
│   ├── crypto_vault.ts            # Zero-trust AES-256-GCM cross-device settings/keys sync
│   ├── auth.ts                    # Constant-time Bearer auth + CSP headers
│   ├── voice.ts                   # Groq Whisper (ZDR) + Workers AI fallback
│   ├── config.ts                  # Feature flags & runtime config
│   └── index.ts                   # Edge router & 2-hour Cron composition root
├── public/
│   ├── index.html                 # Pure-English ŽYREN FRAME PWA shell
│   ├── styles.css                 # Responsive dark-glass design system (320px–4K, 0px overflow)
│   ├── app.js                     # Zero-innerHTML Markdown, BiDi engine, SSE thinking drawer, Edit/Retry
│   ├── attachments.js             # 0ms-CPU browser media, Office XML, PDF & static PE/ELF DLL inspector
│   ├── live_audio.js              # Official Gemini 4 Live WebSocket audio + 1 FPS camera + Live Transcribe
│   ├── sw.js                      # Offline PWA Service Worker
│   ├── _headers                   # Strict edge CSP & Permissions-Policy
│   └── brand/                     # Official ŽYREN 2D marks & icons
├── tools/
│   ├── harness_sync.mjs           # Universal cross-IDE SessionStart/Stop hook engine (anti-subagent firewall)
│   ├── opencode_plugin.js         # Native OpenCode system.transform (30s TTL) + session.idle plugin
│   ├── mcp_stdio_bridge.mjs       # Zero-dep stdio-to-HTTPS MCP bridge for local IDEs
│   ├── rebuild_from_git.py        # 20-year standalone Python SQLite + FTS5 + Style Vault rebuilder
│   └── local_mirror.ps1           # Layer-3 Windows Scheduled Task physical mirror (0 MB RAM)
├── tests/
│   ├── companion.test.ts          # 21 real-SQLite end-to-end architecture, style, thinking & security tests
│   └── helpers/sqlite_d1_mock.ts  # Real `node:sqlite` D1 harness executing production SQL migrations
├── docs/
│   └── adaptive-style-profile/    # Double-blind adversarial research dossier, blind critiques & 30 verified refs
├── wrangler.example.toml          # Clean Cloudflare Workers template (copy to gitignored wrangler.toml)
├── .dev.vars.example              # Clean environment secret template (copy to gitignored .dev.vars)
└── LICENSE                        # MIT License
```

---

## 5-Minute Setup & Deployment (`$0`, Zero Credit Card)

### 1. Local Development & Test Verification

```bash
git clone https://github.com/MONaser04/zyren-ai-companion.git
cd zyren-ai-companion
npm install

# Copy clean templates (both files are strictly gitignored!)
cp wrangler.example.toml wrangler.toml
cp .dev.vars.example .dev.vars

# Set COMPANION_BEARER_TOKEN (32+ random chars) inside .dev.vars
npm run typecheck
npm test
npm run db:migrate:local
npm run dev
# Open http://127.0.0.1:8787
```

### 2. Free Global Deployment on Cloudflare Workers

```bash
# 1. Authenticate with Cloudflare (free account, no card required)
npx wrangler login

# 2. Create 1 free D1 SQLite database and paste its database_id into your local wrangler.toml
npx wrangler d1 create zyren_memory_db

# 3. Apply all 7 SQLite migrations to production D1
npm run db:migrate:remote

# 4. Upload your master bearer token securely
npx wrangler secret put COMPANION_BEARER_TOKEN

# 5. Deploy globally (PWA + /api/* + /mcp + 2-hour Cron)!
npm run deploy
```

> **Tip:** Once deployed, open your Worker URL on any phone or desktop, unlock with your `COMPANION_BEARER_TOKEN`, and add your optional API keys (`Gemini`, `NVIDIA NIM`, `Groq`, `Anthropic`, `Tavily`, `GitHub Vault`) inside **Models & Keys** — they are encrypted with **AES-256-GCM** in D1 and automatically restored on every device you sign into!

---

## Connect Antigravity, Claude Code & OpenCode (Shared Live Memory)

Your Worker exposes a zero-dependency Streamable HTTP MCP endpoint at **`https://<your-worker>.workers.dev/mcp`** with **9 Zero-Delete tools**: `memory_recall`, `memory_remember`, `memory_correct`, `memory_pin_top`, `memory_unpin_top`, `memory_archive`, `memory_restore`, `style_get`, and `style_toggle`. The PWA also includes a **1-Click Copy MCP Panel** under `Models & Keys`.

### Claude Code CLI
```bash
claude mcp add -s user --transport http zyren-ai-companion "https://<your-worker>.workers.dev/mcp" \
  --header "Authorization: Bearer <YOUR_COMPANION_BEARER_TOKEN>"
```

### OpenCode (`~/.config/opencode/opencode.jsonc`)
```json
{
  "mcp": {
    "zyren-ai-companion": {
      "enabled": true,
      "type": "remote",
      "url": "https://<your-worker>.workers.dev/mcp",
      "oauth": false,
      "headers": {
        "Authorization": "Bearer <YOUR_COMPANION_BEARER_TOKEN>"
      }
    }
  }
}
```

### Antigravity (`~/.gemini/config/mcp_config.json`) — Recommended Stdio Bridge (No Token in Config!)
Set `COMPANION_BEARER_TOKEN` and `ZYREN_MCP_URL` in `.dev.vars`, then register:
```json
{
  "mcpServers": {
    "zyren-ai-companion": {
      "command": "node",
      "args": ["/absolute/path/to/zyren-ai-companion/tools/mcp_stdio_bridge.mjs"]
    }
  }
}
```

### Optional 20-Year Local Physical Mirror (`3-2-1` Sovereignty)
```powershell
# Automated Windows Scheduled Task (0 MB background RAM) + full local SQLite FTS5 restore
.\tools\local_mirror.ps1 -InstallScheduledTask -RepoUrl "https://github.com/<USER>/zyren-memory-vault.git" -RebuildSqlite

# Or rebuild a searchable SQLite DB anywhere in 2046 using only Python 3 stdlib:
python tools/rebuild_from_git.py --vault-dir ./zyren-memory-vault --output-db ./restored.db
```

---

## Verification & Automated Test Suite

Running `npm test` executes **21 real-SQLite (`node:sqlite`) end-to-end tests** against all 7 production SQL migrations:

- **SQLite FTS5 + 3 Scoped Triggers + JSON1 Validation** (`integrity-check` + invalid JSON rejection)
- **1-Bit Binary Quantization Accuracy & Sub-Millisecond Scan** (`2,000` vectors × `1024-d` = `256 KB`)
- **Cross-Lingual Arabic → English Hybrid Recall (`0` lexical overlap)** + atomic idempotency deduplication
- **OWASP `ASI06:2026` Anti-Poisoning**, `private_no_llm` isolation, and fail-open `<reply>/<facts>` parsing
- **Day-1 Remote `/mcp` Streamable HTTP JSON-RPC 2.0** (`initialize`, `tools/list`, `memory_recall`, `memory_remember`, `memory_correct`)
- **Guided Dreaming Consolidation + Diff Inbox + 60% D1 Write Circuit Breaker**
- **Immutable GitHub Delta Export + Real Python `rebuild_from_git.py` 20-Year Round-Trip Restore**
- **PWA Static Security Audit** (zero `innerHTML`, zero inline handlers, strict CSP, pure international English UI)
- **Persistent Multi-Conversation CRUD & Multi-Protocol Custom Providers**
- **AES-256-GCM Encrypted Cross-Device Cloud Settings Sync** (zero plaintext secrets in D1)
- **Protocol-Native Per-Model Thinking Serialization** (dynamically adapts per API protocol; zero fake levels)
- **SSRF-Safe URL Reader + OWASP Web Context Fencing + `attachments.js` Security Audit**
- **Conversation Auto-Compacting + SQLite `rowid` Edit/Retry Rewind + Live API `1011` Guard**
- **Pinned Top Rules (`Tier 0`) + Zero-Delete SQLite Engine Triggers + Universal Cross-IDE Harness Sync**
- **Adaptive Personal Style Profile v2.0 (Clean-Signal Register)** (Anti-Subagent/Anti-MCP Human-Speech Guard, `>= 80%` Egyptian Dialect Guard with orthographic normalization, `PATCH` secret/XML sanitization, atomic `(providerId, model)` routing, draft exemplar isolation, `auto_unlocked` + `locked_fields` + 1-click Rollback, `<= 950`-char language-native affirmative register with zero filler priming & zero structure collapse, automatic bilingual IDE/MCP sync, Ephemeral A/B Preview on active chat model, MCP `style_toggle`, and `STYLE_PROFILE.md` + `style_config_v1` + `rebuild_from_git.py` 20-year replay)

---

## Research Foundations & Official References

- **Memory Architecture:** Anthropic Research — *Components of Agent Memory* (Nov 2026); MemGPT (`arXiv:2310.08560`); Zep / Graphiti Bi-Temporal Memory (`arXiv:2501.13956`); Sleep-Time Compute (`arXiv:2504.13171`); Mem0 (`arXiv:2504.19413`); LongMemEval (`arXiv:2410.10813`); LoCoMo (`arXiv:2402.17753`); Chroma *Context Rot* (2025).
- **Multilingual Semantic Search:** BGE-M3 (`arXiv:2402.03216`) + 1-bit Binary Quantization Hamming search.
- **Adaptive Personal Voice & Style:** EMNLP 2025 Style Personalization (`arXiv:2509.14543`); AI Slop (`arXiv:2509.19163`); Style-Eliciting Prompts (`arXiv:2606.05716`); Long-Horizon Drift (`arXiv:2607.28818`); MEMDRIFT Coding IDE Safety (`arXiv:2605.24941`); InMyStyle (`arXiv:2607.29238`); full 30-source verified registry in [docs/adaptive-style-profile/references.md](docs/adaptive-style-profile/references.md).
- **Security:** OWASP GenAI Top 10 for Agentic Applications — **`ASI06:2026` (Memory & Context Poisoning)**.
- **Platform & Protocol Specs:** Cloudflare Workers & Static Assets (`0ms` static CPU), Cloudflare D1 Limits & Retry Best Practices, Google Gemini Live API & Multimodal Files API, Anthropic Adaptive Thinking & Messages API, NVIDIA NIM, Groq Reasoning API, and Model Context Protocol (`2025-03-26` Streamable HTTP).

---

<div align="center">
<sub>Built with engineering discipline by <b>ŽYREN</b> · Sovereign memory that grows with you for decades.</sub>
</div>
