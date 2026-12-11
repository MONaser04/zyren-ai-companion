/**
 * Zero-Dependency Streamable HTTP JSON-RPC 2.0 MCP Channel Adapter (Port 5 — `/mcp`)
 * - <0.2ms CPU, zero heavy MCP SDKs
 * - Secured via static `Authorization: Bearer <token>` (NO `/.well-known` OAuth discovery!)
 * - Plugs directly into Antigravity, OpenCode, Cursor, Gemini CLI, or any MCP client
 * - Exposes 3 coarse-grained tools: `memory_recall`, `memory_remember`, `memory_correct`
 */

import { jsonResponse, verifyBearerAuth } from "./auth";
import type { CompanionEnv, FeatureConfig } from "./config";
import {
  computeIdempotencyKey,
  generateUlid,
  indexFactVector,
  normalizeCanonicalEnglish,
  normalizeSpaceSlug,
  recallMemories,
  regenerateLivingProfile,
  rememberFact,
} from "./memory";
import type {
  ChannelAdapter,
  EpistemicClass,
  FactRecord,
  MemoryStore,
  SemanticEngine,
} from "./ports";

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
      "Recall the user's Living Profile Anchor and top relevant lifelong personal memories (canonical English facts via hybrid porter FTS5 + 1-bit semantic search). Call at the start of sessions or whenever personal context, preferences, goals, or past decisions matter.",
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
      },
      required: ["query"],
    },
  },
  {
    name: "memory_remember",
    description:
      "Persist a durable personal fact, decision, goal, preference, or milestone in clean canonical English into the user's real-time lifelong memory. Never store passwords, bank details, or private keys.",
    inputSchema: {
      type: "object",
      properties: {
        fact: {
          type: "string",
          description: "Concise, atomic canonical English claim.",
        },
        space: {
          type: "string",
          description: "Lowercase topic/project space slug (default: 'general').",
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
      },
      required: ["fact"],
    },
  },
  {
    name: "memory_correct",
    description:
      "Bi-temporally supersede or deactivate an outdated/incorrect fact by its ID without erasing historical records.",
    inputSchema: {
      type: "object",
      properties: {
        old_fact_id: {
          type: "string",
          description: "ULID of the existing active fact to supersede or deactivate.",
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
        const limit = Math.max(1, Math.min(20, Number(args.limit ?? 8)));

        const [profile, hits, spaces] = await Promise.all([
          this.store.getProfile(),
          recallMemories(this.store, this.semantic, this.config, {
            query,
            space,
            includePrivate: false, // NEVER expose private_no_llm over external MCP!
            limit,
          }),
          this.store.listSpaces(),
        ]);

        const payload = {
          living_profile: profile?.markdown ?? "",
          spaces,
          matches: hits.map((h) => ({
            id: h.fact.id,
            space: h.fact.space,
            fact: h.fact.fact,
            epistemic_class: h.fact.epistemicClass,
            importance: h.fact.importance,
            valid_from: h.fact.validFrom,
            sources: h.sources,
            score: Number(h.score.toFixed(4)),
          })),
        };

        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          isError: false,
        });
      }

      if (toolName === "memory_remember") {
        const factText = String(args.fact ?? "").trim();
        if (factText.length < 4) {
          return rpcError(id, -32602, "Argument 'fact' must be a non-empty canonical English claim.");
        }
        const space = normalizeSpaceSlug(args.space ? String(args.space) : "general");
        const keywords = args.keywords ? String(args.keywords) : undefined;
        const epistemicClass = (args.epistemic_class ?? "direct_user_claim") as EpistemicClass;
        const importance = Math.max(1, Math.min(5, Number(args.importance ?? 3)));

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

        const { fact, inserted } = await rememberFact(this.store, this.semantic, this.config, {
          fact: factText,
          space,
          keywords,
          epistemicClass,
          importance,
          sourceEpisodeId: epId,
          nowIso,
        });

        if (inserted && epistemicClass === "direct_user_claim" && importance >= 3) {
          await regenerateLivingProfile(this.store, nowIso);
        }

        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify({ inserted, id: fact.id, space: fact.space, fact: fact.fact }),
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
          const ok = await this.store.deactivateFact(oldFactId, nowIso);
          if (ok) await regenerateLivingProfile(this.store, nowIso);
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify({ ok, deactivated: oldFactId }) }],
            isError: !ok,
          });
        }

        const newFactText = String(args.new_fact).trim();
        const factNorm = normalizeCanonicalEnglish(newFactText);
        const space = normalizeSpaceSlug(args.space ? String(args.space) : oldFact.space);
        const newId = generateUlid();
        const idempotencyKey = await computeIdempotencyKey(factNorm, `supersede:${oldFactId}`);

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
              }),
            },
          ],
          isError: !superseded,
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
