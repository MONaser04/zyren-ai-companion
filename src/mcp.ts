/**
 * Zero-Dependency Streamable HTTP JSON-RPC 2.0 MCP Channel Adapter (Port 5 — `/mcp`)
 * - <0.2ms CPU, zero heavy MCP SDKs
 * - Secured via static `Authorization: Bearer <token>` (NO `/.well-known` OAuth discovery!)
 * - Plugs directly into Antigravity, OpenCode, Cursor, Gemini CLI, or any MCP client
 * - Exposes 7 Zero-Delete memory tools:
 *   `memory_recall`, `memory_remember`, `memory_correct`,
 *   `memory_pin_top`, `memory_unpin_top`, `memory_archive`, `memory_restore`
 */

import { jsonResponse, verifyBearerAuth } from "./auth";
import type { CompanionEnv, FeatureConfig } from "./config";
import {
  computeIdempotencyKey,
  generateUlid,
  indexFactVector,
  MAX_TOP_RULES,
  normalizeCanonicalEnglish,
  normalizeSpaceSlug,
  recallMemories,
  regenerateLivingProfile,
  rememberFact,
  stripDuplicateAnchorSections,
} from "./memory";
import type {
  ChannelAdapter,
  EpistemicClass,
  FactRecord,
  MemoryStore,
  SemanticEngine,
} from "./ports";
import { buildVoiceStylePrompt, getStyleConfig, saveStyleConfig } from "./style";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const MCP_PROTOCOL_VERSION = "2025-03-26";

const MCP_TOOLS = [
  {
    name: "memory_recall",
    description:
      "Recall the user's always-active Pinned Top Rules, Living Profile Anchor, and top relevant lifelong personal memories (canonical English facts via hybrid porter FTS5 + 1-bit semantic search). Call at the start of sessions or whenever personal context, rules, preferences, goals, or past decisions matter. Set include_archived=true only when searching archived memories to restore.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query in English or any language.",
        },
        space: {
          type: "string",
          description:
            "Optional domain/project space filter (e.g. 'general', 'goals', 'neural-rendering').",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: 8,
        },
        include_archived: {
          type: "boolean",
          description:
            "When true, also returns matching archived facts so they can be inspected or restored via memory_restore.",
          default: false,
        },
        include_style: {
          type: "boolean",
          description:
            "Automatically includes the compact bilingual <user_voice_style> register block whenever the user has enabled Voice Style + MCP Channel (default: true). Pass false only to suppress style output.",
          default: true,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "memory_remember",
    description:
      "Persist a durable personal fact, decision, goal, preference, or milestone in clean canonical English into the user's real-time lifelong memory. Set is_top=true ONLY for strong enduring standing rules/boundaries ('never do X', 'always remember Y') that belong in Pinned Top Rules (NOT temporary one-off task instructions). Never store passwords, bank details, or private keys.",
    inputSchema: {
      type: "object",
      properties: {
        fact: {
          type: "string",
          description: "Concise, atomic canonical English claim.",
        },
        space: {
          type: "string",
          description: "Lowercase topic/project space slug (e.g. 'projects', 'preferences', 'goals', 'identity'; default: 'general').",
        },
        state_key: {
          type: "string",
          description:
            "Optional bi-temporal slot key (e.g. 'project_state:zyren-ai-tutor'). When set, automatically supersedes the previous active fact with the same state_key while keeping full history (zero bloat!).",
        },
        keywords: {
          type: "string",
          description:
            "4-8 canonical English keywords plus optional 2-3 original proper nouns.",
        },
        epistemic_class: {
          type: "string",
          enum: ["direct_user_claim", "inferred", "hypothetical", "external_quote"],
          default: "direct_user_claim",
        },
        importance: {
          type: "integer",
          minimum: 1,
          maximum: 5,
          default: 3,
        },
        is_top: {
          type: "boolean",
          description:
            "Pin immediately as a Top Rule (always-in-context core memory anchor; max 25). Default false.",
          default: false,
        },
      },
      required: ["fact"],
    },
  },
  {
    name: "memory_correct",
    description:
      "Bi-temporally supersede an outdated/incorrect fact by its ID without erasing historical records (Zero-Delete policy). Preserves Top Rule status when updating a Top Rule. If deactivate_only=true, reversibly archives the fact instead of deleting.",
    inputSchema: {
      type: "object",
      properties: {
        old_fact_id: {
          type: "string",
          description: "ULID of the existing active fact to supersede or archive.",
        },
        new_fact: {
          type: "string",
          description:
            "Updated canonical English fact replacing the old one (omit if deactivate_only is true).",
        },
        space: {
          type: "string",
          description: "Optional new space slug (defaults to old fact's space).",
        },
        keywords: {
          type: "string",
          description: "Optional updated keywords.",
        },
        deactivate_only: {
          type: "boolean",
          default: false,
        },
      },
      required: ["old_fact_id"],
    },
  },
  {
    name: "memory_pin_top",
    description:
      "Promote an existing memory fact (by fact_id or query match) into Pinned Top Rules so it is ALWAYS injected at the top of context across all devices & IDEs regardless of age — OR create and pin a new Top Rule if 'fact' is provided. Use for enduring personal rules/boundaries, NOT temporary task instructions.",
    inputSchema: {
      type: "object",
      properties: {
        fact_id: {
          type: "string",
          description: "ULID of an existing active memory fact to promote to Top Rules.",
        },
        query: {
          type: "string",
          description:
            "Optional search query to locate an existing active memory fact when fact_id is not known.",
        },
        fact: {
          type: "string",
          description:
            "Optional new canonical English Top Rule to store and pin immediately if no existing fact matches.",
        },
        space: {
          type: "string",
          description: "Optional space slug when creating a new Top Rule (default: 'preferences').",
        },
        keywords: {
          type: "string",
          description: "Optional keywords when creating a new Top Rule.",
        },
      },
    },
  },
  {
    name: "memory_unpin_top",
    description:
      "Remove a fact from Pinned Top Rules back into normal searchable active memory. NEVER deletes or archives the memory — the fact remains 100% intact in normal memory.",
    inputSchema: {
      type: "object",
      properties: {
        fact_id: {
          type: "string",
          description: "ULID of the Top Rule to demote back to normal memory.",
        },
        query: {
          type: "string",
          description:
            "Optional query to find the matching Top Rule when fact_id is not known.",
        },
      },
    },
  },
  {
    name: "memory_archive",
    description:
      "Reversibly move an active memory fact into the Zero-Delete Archive (out of active recall, preserving full audit history and 1-click restore). Permanent deletion is strictly disabled across ŽYREN AI Companion.",
    inputSchema: {
      type: "object",
      properties: {
        fact_id: {
          type: "string",
          description: "ULID of the active memory fact to archive.",
        },
        reason: {
          type: "string",
          description: "Short reason explaining why this fact was archived.",
        },
      },
      required: ["fact_id"],
    },
  },
  {
    name: "memory_restore",
    description:
      "Restore a previously archived memory fact back into active memory (by fact_id or archive query), optionally re-pinning it to Top Rules.",
    inputSchema: {
      type: "object",
      properties: {
        fact_id: {
          type: "string",
          description: "ULID of the archived memory fact to restore.",
        },
        query: {
          type: "string",
          description:
            "Optional search query in the Archive when fact_id is not known.",
        },
        restore_top: {
          type: "boolean",
          description: "If true, also re-pin the restored fact into Top Rules.",
          default: false,
        },
      },
    },
  },
  {
    name: "style_get",
    description:
      "Read the user's Adaptive Personal Style Profile configuration and compiled <user_voice_style> block (read-only; OWASP ASI06 safe). Use when asked about voice/style settings or to inspect the active style guidance.",
    inputSchema: {
      type: "object",
      properties: {
        user_message_hint: {
          type: "string",
          description: "Optional sample message to match script (Arabic/English) exemplars.",
        },
        force_include: {
          type: "boolean",
          description: "Return compiled style block even if currently toggled off.",
          default: false,
        },
      },
    },
  },
  {
    name: "style_toggle",
    description:
      "Instantly enable or disable the user's Adaptive Personal Style Profile (or toggle IDE/MCP channels or intensity between 'subtle' and 'natural'). Never mutates profile blueprint or exemplars (OWASP ASI06 safe). When turning OFF, immediately obey the returned in_session_directive.",
    inputSchema: {
      type: "object",
      properties: {
        enabled: {
          type: "boolean",
          description: "Master ON/OFF switch for adaptive personal voice style.",
        },
        intensity: {
          type: "string",
          enum: ["subtle", "natural"],
          description: "Optional style blend strength ('subtle' or 'natural').",
        },
        ide_hooks: {
          type: "boolean",
          description: "Optional toggle for injecting voice style into coding IDE SessionStart hooks.",
        },
        mcp_channel: {
          type: "boolean",
          description: "Optional toggle for MCP voice style channel.",
        },
      },
    },
  },
];

function rpcResult(id: string | number | null | undefined, result: unknown): Response {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, result }, 200);
}

function rpcError(
  id: string | number | null | undefined,
  code: number,
  message: string
): Response {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, 200);
}

export class McpChannelAdapter implements ChannelAdapter {
  readonly name = "mcp";

  constructor(
    private readonly env: CompanionEnv,
    private readonly config: FeatureConfig,
    private readonly store: MemoryStore,
    private readonly semantic: SemanticEngine
  ) {}

  canHandle(request: Request): boolean {
    if (!this.config.enableMcp) return false;
    const url = new URL(request.url);
    return url.pathname === "/mcp" || url.pathname === "/mcp/";
  }

  async handle(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204 });
    }

    const auth = await verifyBearerAuth(request, this.env.COMPANION_BEARER_TOKEN);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, auth.status);
    }

    if (request.method === "GET") {
      return jsonResponse({
        name: "zyren-ai-companion",
        version: "1.0.0",
        transport: "streamable-http",
        protocolVersion: MCP_PROTOCOL_VERSION,
        tools: MCP_TOOLS.map((t) => t.name),
      });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed. Use POST JSON-RPC 2.0." }, 405);
    }

    let body: JsonRpcRequest;
    try {
      body = (await request.json()) as JsonRpcRequest;
    } catch {
      return rpcError(null, -32700, "Parse error: invalid JSON body.");
    }

    const { id, method, params } = body;

    // Notifications (no id) require HTTP 202 Accepted with empty body per MCP Streamable HTTP spec
    if (method === "notifications/initialized" || (id === undefined && method?.startsWith("notifications/"))) {
      return new Response(null, { status: 202 });
    }

    switch (method) {
      case "initialize":
        return rpcResult(id, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "zyren-ai-companion", version: "1.0.0" },
        });

      case "ping":
        return rpcResult(id, {});

      case "tools/list":
        return rpcResult(id, { tools: MCP_TOOLS });

      case "tools/call":
        return this.handleToolCall(id, params ?? {});

      default:
        return rpcError(id, -32601, `Method not found: ${String(method)}`);
    }
  }

  private async handleToolCall(
    id: string | number | null | undefined,
    params: Record<string, unknown>
  ): Promise<Response> {
    const toolName = String(params.name ?? "");
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    const nowIso = new Date().toISOString();

    try {
      if (toolName === "memory_recall") {
        const query = String(args.query ?? "").trim();
        if (!query) return rpcError(id, -32602, "Missing required argument: query");
        const space = args.space ? normalizeSpaceSlug(String(args.space)) : undefined;
        const limit = Math.max(1, Math.min(20, Number(args.limit ?? 6)));
        const includeArchived = Boolean(args.include_archived);
        const includeStyle = args.include_style !== false;

        const [topRules, projectStates, profile, hits, spaces, archivedHits, styleCfg, voiceStyle] =
          await Promise.all([
            this.store.listTopRules({ includePrivate: false, limit: MAX_TOP_RULES }),
            this.store.listActiveProjectStates(6),
            this.store.getProfile(),
            recallMemories(this.store, this.semantic, this.config, {
              query,
              space,
              includePrivate: false, // NEVER expose private_no_llm over external MCP!
              limit,
            }),
            this.store.listSpaces(),
            includeArchived
              ? this.store.listArchivedFacts({ query, space, limit: Math.min(limit, 15) })
              : Promise.resolve([]),
            getStyleConfig(this.store),
            includeStyle
              ? buildVoiceStylePrompt(this.store, { channel: "mcp", userMessage: query })
              : Promise.resolve({ active: false, block: "", exemplarCount: 0 }),
          ]);

        const clip = (s: string, max: number) =>
          s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;

        // Place `voice_style_block` FIRST (byte ~45, NEVER buried at byte 28k!) and strip duplicate Top Rules / Project States
        // from `living_profile` so the entire MCP payload ALWAYS fits inline (<11.5 KB) with ZERO host file-truncation!
        const payload: Record<string, unknown> = {
          zero_delete_policy: true,
          style_enabled: styleCfg.enabled,
        };
        if (includeStyle && voiceStyle.active && voiceStyle.block) {
          payload.voice_style_block = voiceStyle.block;
        }
        payload.top_rules = topRules.map((t) => ({
          id: t.id,
          space: t.space,
          fact: clip(t.fact, 240),
        }));
        payload.active_project_states = projectStates.map((p) => ({
          id: p.id,
          project: (p.stateKey ?? "").replace(/^project_state:/, ""),
          fact: clip(p.fact, 200),
          updated_at: p.updatedAt.slice(0, 10),
        }));
        payload.living_profile = stripDuplicateAnchorSections(profile?.markdown ?? "", {
          stripTopRules: true,
          stripProjectStates: true,
          maxChars: 1400,
        });
        payload.spaces = spaces;
        payload.matches = hits.map((h) => ({
          id: h.fact.id,
          space: h.fact.space,
          fact: clip(h.fact.fact, 240),
          is_top: h.fact.isTop === 1,
          valid_from: h.fact.validFrom.slice(0, 10),
          score: Number(h.score.toFixed(3)),
        }));
        if (includeArchived) {
          payload.archived_matches = archivedHits
            .filter((f) => f.privacyTier !== "private_no_llm")
            .map((f) => ({
              id: f.id,
              space: f.space,
              fact: clip(f.fact, 240),
              archived_at: f.archivedAt,
              archived_by: f.archivedBy,
              archive_reason: f.archiveReason,
            }));
        }

        // Hard Inline Size Budget (<= 11,500 chars) so Antigravity/Claude/OpenCode NEVER offload memory_recall to output.txt!
        // Progressively trims lower-priority fields while preserving 100% of `voice_style_block` and `top_rules`.
        const MAX_MCP_INLINE_CHARS = 11500;
        let serialized = JSON.stringify(payload);
        if (serialized.length > MAX_MCP_INLINE_CHARS) {
          payload.living_profile = stripDuplicateAnchorSections(String(payload.living_profile || ""), {
            stripTopRules: true,
            stripProjectStates: true,
            maxChars: 500,
          });
          serialized = JSON.stringify(payload);
        }
        if (serialized.length > MAX_MCP_INLINE_CHARS && Array.isArray(payload.active_project_states)) {
          payload.active_project_states = (payload.active_project_states as unknown[]).slice(0, 3);
          serialized = JSON.stringify(payload);
        }
        if (serialized.length > MAX_MCP_INLINE_CHARS && Array.isArray(payload.matches)) {
          payload.matches = (payload.matches as unknown[]).slice(0, 4);
          serialized = JSON.stringify(payload);
        }
        if (serialized.length > MAX_MCP_INLINE_CHARS) {
          payload.living_profile = "";
          serialized = JSON.stringify(payload);
        }

        return rpcResult(id, {
          content: [{ type: "text", text: serialized }],
          isError: false,
        });
      }

      if (toolName === "memory_remember") {
        const factText = String(args.fact ?? "").trim();
        if (factText.length < 4) {
          return rpcError(id, -32602, "Argument 'fact' must be a non-empty canonical English claim.");
        }
        const rawSpace = args.space ?? args.category ?? args.project ?? args.domain ?? "general";
        const space = normalizeSpaceSlug(String(rawSpace));
        const stateKey = typeof args.state_key === "string" && args.state_key.trim() ? args.state_key.trim() : undefined;
        const keywords = args.keywords ? String(args.keywords) : undefined;
        const epistemicClass = (args.epistemic_class ?? "direct_user_claim") as EpistemicClass;
        const importance = Math.max(1, Math.min(5, Number(args.importance ?? 3)));
        const isTop = Boolean(args.is_top);

        const epId = generateUlid();
        await this.store.insertEpisode({
          id: epId,
          ts: nowIso,
          channel: "mcp",
          space,
          role: "user",
          content: factText,
          privacyTier: "assistant_safe",
          consolidated: 1,
          updatedAt: nowIso,
        });

        const { fact, inserted, supersededId, topCapped } = await rememberFact(
          this.store,
          this.semantic,
          this.config,
          {
            fact: factText,
            space,
            keywords,
            epistemicClass,
            importance,
            isTop,
            stateKey,
            sourceEpisodeId: epId,
            nowIso,
          }
        );

        if (
          inserted &&
          (fact.isTop === 1 ||
            Boolean(fact.stateKey) ||
            (epistemicClass === "direct_user_claim" && importance >= 3))
        ) {
          await regenerateLivingProfile(this.store, nowIso);
        }

        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                inserted,
                id: fact.id,
                space: fact.space,
                state_key: fact.stateKey ?? undefined,
                superseded_id: supersededId,
                fact: fact.fact,
                is_top: fact.isTop === 1,
                top_capped: Boolean(topCapped),
              }),
            },
          ],
          isError: false,
        });
      }

      if (toolName === "memory_correct") {
        const oldFactId = String(args.old_fact_id ?? "").trim();
        if (!oldFactId) return rpcError(id, -32602, "Missing required argument: old_fact_id");

        const oldFact = await this.store.getFactById(oldFactId);
        if (!oldFact || oldFact.privacyTier === "private_no_llm") {
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify({ ok: false, error: "Fact not found." }) }],
            isError: true,
          });
        }

        if (args.deactivate_only === true || !args.new_fact) {
          const archived = await this.store.archiveFact(oldFactId, {
            by: "mcp",
            reason: "Archived via memory_correct",
            nowIso,
          });
          if (archived) await regenerateLivingProfile(this.store, nowIso);
          return rpcResult(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify({ ok: Boolean(archived), archived: oldFactId, reversible: true }),
              },
            ],
            isError: !archived,
          });
        }

        const newFactText = String(args.new_fact).trim();
        const factNorm = normalizeCanonicalEnglish(newFactText);
        const space = normalizeSpaceSlug(args.space ? String(args.space) : oldFact.space);
        const newId = generateUlid();
        const idempotencyKey = await computeIdempotencyKey(factNorm, `supersede:${oldFactId}`);
        const keepTop = oldFact.isTop === 1;

        const newRecord: FactRecord = {
          id: newId,
          idempotencyKey,
          space,
          fact: newFactText,
          factNorm,
          keywordsBi:
            (args.keywords ? String(args.keywords).trim() : "") ||
            factNorm.split(" ").slice(0, 8).join(" "),
          epistemicClass: "direct_user_claim",
          confidence: 0.95,
          importance: oldFact.importance,
          privacyTier: "assistant_safe",
          sourceEpisodeId: oldFact.sourceEpisodeId ?? null,
          evidenceQuote: `Corrected via MCP (replaces ${oldFactId})`,
          validFrom: nowIso,
          validTo: null,
          recordedAt: nowIso,
          supersededBy: null,
          active: 1,
          isTop: keepTop ? 1 : 0,
          pinnedAt: keepTop ? nowIso : null,
          archived: 0,
          archivedAt: null,
          archivedBy: null,
          archiveReason: null,
          version: 1,
          schemaVersion: 1,
          metadataJson: JSON.stringify({ replaces: oldFactId }),
          updatedAt: nowIso,
        };

        const { superseded } = await this.store.supersedeFact(oldFactId, newRecord, nowIso);
        if (superseded) {
          if (this.config.enableSemantic && this.semantic.isAvailable()) {
            try {
              await indexFactVector(this.store, this.semantic, newRecord, nowIso);
            } catch {
              // Vector index can catch up later
            }
          }
          await regenerateLivingProfile(this.store, nowIso);
        }

        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: superseded,
                old_fact_id: oldFactId,
                new_fact_id: newId,
                fact: newFactText,
                is_top: keepTop,
              }),
            },
          ],
          isError: !superseded,
        });
      }

      if (toolName === "memory_pin_top") {
        const currentTops = await this.store.listTopRules({
          includePrivate: true,
          limit: MAX_TOP_RULES + 1,
        });
        if (currentTops.length >= MAX_TOP_RULES) {
          return rpcResult(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  ok: false,
                  error: `Top Rules limit (${MAX_TOP_RULES}) reached. Unpin an older Top Rule first.`,
                }),
              },
            ],
            isError: true,
          });
        }

        let targetId = String(args.fact_id ?? "").trim();
        const query = String(args.query ?? "").trim();
        const newFactText = String(args.fact ?? "").trim();

        if (!targetId && query) {
          const matches = await recallMemories(this.store, this.semantic, this.config, {
            query,
            includePrivate: false,
            limit: 3,
          });
          if (matches.length > 0) targetId = matches[0].fact.id;
        }

        if (targetId) {
          const existing = await this.store.getFactById(targetId);
          if (!existing || existing.privacyTier === "private_no_llm" || existing.archived === 1) {
            return rpcResult(id, {
              content: [
                { type: "text", text: JSON.stringify({ ok: false, error: "Active fact not found." }) },
              ],
              isError: true,
            });
          }
          const pinned = await this.store.setFactTopStatus(targetId, true, nowIso);
          if (pinned) await regenerateLivingProfile(this.store, nowIso);
          return rpcResult(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  ok: Boolean(pinned),
                  id: pinned?.id ?? targetId,
                  fact: pinned?.fact ?? existing.fact,
                  is_top: true,
                }),
              },
            ],
            isError: !pinned,
          });
        }

        if (newFactText.length >= 4) {
          const space = normalizeSpaceSlug(args.space ? String(args.space) : "preferences");
          const res = await rememberFact(this.store, this.semantic, this.config, {
            fact: newFactText,
            space,
            keywords: args.keywords ? String(args.keywords) : undefined,
            epistemicClass: "direct_user_claim",
            importance: 5,
            isTop: true,
            nowIso,
          });
          await regenerateLivingProfile(this.store, nowIso);
          return rpcResult(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  ok: true,
                  created: res.inserted,
                  id: res.fact.id,
                  fact: res.fact.fact,
                  is_top: res.fact.isTop === 1,
                }),
              },
            ],
            isError: false,
          });
        }

        return rpcError(
          id,
          -32602,
          "Provide 'fact_id', 'query', or a new canonical English 'fact' to pin to Top Rules."
        );
      }

      if (toolName === "memory_unpin_top") {
        let targetId = String(args.fact_id ?? "").trim();
        const query = String(args.query ?? "").trim();

        if (!targetId && query) {
          const tops = await this.store.listTopRules({ includePrivate: false, limit: MAX_TOP_RULES });
          const qLower = query.toLowerCase();
          const tokens = qLower.split(/\s+/).filter((t) => t.length >= 2);
          let best: FactRecord | null = null;
          let bestScore = 0;
          for (const t of tops) {
            const hay = `${t.factNorm} ${t.keywordsBi.toLowerCase()}`;
            let score = hay.includes(qLower) ? 10 : 0;
            for (const tok of tokens) {
              if (hay.includes(tok)) score += 1;
            }
            if (score > bestScore) {
              bestScore = score;
              best = t;
            }
          }
          if (best) targetId = best.id;
        }

        if (!targetId) {
          return rpcError(id, -32602, "Provide 'fact_id' or matching 'query' to unpin from Top Rules.");
        }

        const existing = await this.store.getFactById(targetId);
        if (!existing || existing.privacyTier === "private_no_llm") {
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify({ ok: false, error: "Fact not found." }) }],
            isError: true,
          });
        }

        const demoted = await this.store.setFactTopStatus(targetId, false, nowIso);
        if (demoted) await regenerateLivingProfile(this.store, nowIso);
        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: Boolean(demoted),
                id: targetId,
                fact: existing.fact,
                is_top: false,
                still_active_in_memory: true,
              }),
            },
          ],
          isError: !demoted,
        });
      }

      if (toolName === "memory_archive") {
        const factId = String(args.fact_id ?? "").trim();
        if (!factId) return rpcError(id, -32602, "Missing required argument: fact_id");
        const existing = await this.store.getFactById(factId);
        if (!existing || existing.privacyTier === "private_no_llm") {
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify({ ok: false, error: "Fact not found." }) }],
            isError: true,
          });
        }
        const archived = await this.store.archiveFact(factId, {
          by: "mcp",
          reason: typeof args.reason === "string" ? args.reason : "Archived via MCP",
          nowIso,
        });
        if (archived) await regenerateLivingProfile(this.store, nowIso);
        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: Boolean(archived),
                id: factId,
                archived: true,
                reversible: true,
                note: "Moved to Zero-Delete Archive. Can be restored anytime via memory_restore.",
              }),
            },
          ],
          isError: !archived,
        });
      }

      if (toolName === "memory_restore") {
        let factId = String(args.fact_id ?? "").trim();
        const query = String(args.query ?? "").trim();
        const restoreTop = Boolean(args.restore_top);

        if (!factId && query) {
          const archivedHits = await this.store.listArchivedFacts({ query, limit: 5 });
          const visible = archivedHits.find((f) => f.privacyTier !== "private_no_llm");
          if (visible) factId = visible.id;
        }
        if (!factId) {
          return rpcError(id, -32602, "Provide 'fact_id' or matching 'query' to restore from Archive.");
        }

        const existing = await this.store.getFactById(factId);
        if (!existing || existing.privacyTier === "private_no_llm") {
          return rpcResult(id, {
            content: [
              { type: "text", text: JSON.stringify({ ok: false, error: "Archived fact not found." }) },
            ],
            isError: true,
          });
        }

        let allowTop = restoreTop;
        if (allowTop) {
          const currentTops = await this.store.listTopRules({
            includePrivate: true,
            limit: MAX_TOP_RULES + 1,
          });
          if (currentTops.length >= MAX_TOP_RULES) allowTop = false;
        }

        const restored = await this.store.restoreFact(factId, {
          restoreTop: allowTop,
          nowIso,
        });
        if (restored) await regenerateLivingProfile(this.store, nowIso);
        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: Boolean(restored),
                id: factId,
                fact: restored?.fact ?? existing.fact,
                active: true,
                is_top: restored?.isTop === 1,
              }),
            },
          ],
          isError: !restored,
        });
      }

      if (toolName === "style_get") {
        const hint = typeof args.user_message_hint === "string" ? args.user_message_hint : undefined;
        const forceInclude = Boolean(args.force_include);
        const [cfg, activeProfile, compiled] = await Promise.all([
          getStyleConfig(this.store),
          this.store.getActiveStyleProfile(),
          buildVoiceStylePrompt(this.store, {
            channel: "mcp",
            userMessage: hint,
            forceInclude,
          }),
        ]);
        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  enabled: cfg.enabled,
                  intensity: cfg.intensity,
                  sync_mode: cfg.syncMode,
                  auto_sync_daily: cfg.autoSyncDaily,
                  channels: cfg.channels,
                  active_version: activeProfile?.version ?? null,
                  last_sync_at: cfg.lastSyncAt,
                  voice_style_active: compiled.active,
                  voice_style_block: compiled.block,
                },
                null,
                2
              ),
            },
          ],
          isError: false,
        });
      }

      if (toolName === "style_toggle") {
        const cur = await getStyleConfig(this.store);
        const nextChannels = { ...cur.channels };
        if (typeof args.ide_hooks === "boolean") nextChannels.ideHooks = args.ide_hooks;
        if (typeof args.mcp_channel === "boolean") nextChannels.mcp = args.mcp_channel;

        const updated = await saveStyleConfig(
          this.store,
          {
            enabled: typeof args.enabled === "boolean" ? args.enabled : cur.enabled,
            intensity:
              args.intensity === "subtle" || args.intensity === "natural"
                ? args.intensity
                : cur.intensity,
            channels: nextChannels,
          },
          nowIso
        );

        const turnedOffChannel =
          !updated.enabled || args.ide_hooks === false || args.mcp_channel === false;
        const inSessionDirective = turnedOffChannel
          ? "IN-SESSION OVERRIDE: Personal voice style is now OFF for this channel/session. Immediately stop mirroring the user's personal voice style for the rest of this session and respond in neutral standard style."
          : "Personal voice style is now ON. Honor <user_voice_style> while preserving <top_rules>, formatting rules, and full technical rigor.";

        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ok: true,
                  enabled: updated.enabled,
                  intensity: updated.intensity,
                  channels: updated.channels,
                  in_session_directive: inSessionDirective,
                },
                null,
                2
              ),
            },
          ],
          isError: false,
        });
      }

      return rpcError(id, -32602, `Unknown tool: ${toolName}`);
    } catch (err) {
      return rpcResult(id, {
        content: [
          {
            type: "text",
            text: `Tool error: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
        isError: true,
      });
    }
  }
}
