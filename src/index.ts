/**
 * ŽYREN AI Companion v1.0 — Composition Root & Edge Router (`src/index.ts`)
 * - `/api/*` : Private PWA REST API (Bearer auth + same-origin + strict CSP + zero-`innerHTML` contract)
 * - `/mcp`   : Zero-dependency Streamable HTTP JSON-RPC 2.0 MCP Server (Antigravity / OpenCode / Any MCP)
 * - Static   : Served directly via Cloudflare Workers Static Assets (`run_worker_first = ["/api/*", "/mcp"]` -> 0ms CPU!)
 * - Cron     : Automated consolidation ("Dreaming") + immutable GitHub delta backup (`3-2-1` Vault)
 */

import { checkSameOrigin, jsonResponse, SECURITY_HEADERS, verifyBearerAuth } from "./auth";
import { GitHubVaultExporter } from "./backup_github";
import { maybeCompactConversation } from "./compact";
import { loadConfig, mergeRequestKeys, type CompanionEnv } from "./config";
import { applyPendingDiffDecision, runConsolidationPass } from "./consolidate";
import {
  decryptSettingsVault,
  encryptSettingsVault,
  SETTINGS_META_KEY,
  type SyncedUserSettings,
} from "./crypto_vault";
import { createSemanticEngine } from "./embeddings";
import {
  buildHarnessContext,
  processHarnessCheckpoint,
  type HarnessCheckpointRequest,
} from "./harness";
import { McpChannelAdapter } from "./mcp";
import {
  computeIdempotencyKey,
  executeChatTurn,
  formatTopRulesBlock,
  generateUlid,
  indexFactVector,
  MAX_TOP_RULES,
  normalizeCanonicalEnglish,
  normalizeSpaceSlug,
  rebuildAllVectorShards,
  recallMemories,
  regenerateLivingProfile,
  rememberFact,
} from "./memory";
import type {
  ChatAttachment,
  ChatCitation,
  EpistemicClass,
  FactRecord,
  PrivacyTier,
  ProviderProtocol,
} from "./ports";
import { MultiProviderChat } from "./providers";
import { D1MemoryStore } from "./store_d1";
import {
  appendOffVoiceFeedback,
  buildVoiceStylePrompt,
  detectStyleScript,
  getStyleConfig,
  parseBlueprint,
  previewStyleComparison,
  resolveUserAuthorizedStyleModel,
  rollbackStyleProfile,
  runStyleSyncPass,
  sanitizeExemplarPatch,
  sanitizeUserStyleConfigPatch,
  saveManualStyleEdit,
  saveStyleConfig,
  scrubStyleSecrets,
  sha256Hex,
  stripAllXmlTags,
  type StyleBlueprint,
} from "./style";
import { getModelThinkingSpec } from "./thinking_catalog";
import { transcribeAudioFile } from "./voice";
import {
  extractPublicUrls,
  formatUntrustedWebContext,
  readPublicUrl,
  runLiveWebSearch,
} from "./web_tools";

async function parseJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export default {
  async fetch(
    request: Request,
    env: CompanionEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    const config = loadConfig(env);
    const url = new URL(request.url);
    const path = url.pathname;

    // 1. Public minimal health probe (zero private data exposed)
    if (path === "/api/health" && request.method === "GET") {
      return jsonResponse({
        status: "ok",
        app: "zyren-ai-companion",
        version: "1.0.0",
        features: {
          semantic: config.enableSemantic,
          rerank: config.enableRerank,
          consolidation: config.enableConsolidation,
          githubSync: config.enableGithubSync,
          pwa: config.enablePwa,
          mcp: config.enableMcp,
        },
      });
    }

    const store = new D1MemoryStore(env.DB);
    const embedOverride = url.searchParams.get("embed_engine") as
      | "cloudflare_bge_m3"
      | "nvidia_nim"
      | "disabled"
      | null;
    const semantic = createSemanticEngine(env, config, embedOverride ?? undefined);

    // 2. Remote MCP Channel (`/mcp` — Day-1 Antigravity, OpenCode, Cursor, Gemini CLI)
    const mcp = new McpChannelAdapter(env, config, store, semantic);
    if (mcp.canHandle(request)) {
      const resp = await mcp.handle(request);
      ctx.waitUntil(store.flushDailyWriteMeter(new Date().toISOString()));
      return resp;
    }

    // 3. Private PWA API (`/api/*`)
    if (path.startsWith("/api/")) {
      if (!config.enablePwa && path !== "/api/sync") {
        return jsonResponse({ error: "PWA API disabled via ENABLE_PWA=false." }, 404);
      }
      if (!checkSameOrigin(request)) {
        return jsonResponse({ error: "Cross-origin browser request blocked." }, 403);
      }
      const auth = await verifyBearerAuth(request, env.COMPANION_BEARER_TOKEN);
      if (!auth.ok) {
        return jsonResponse({ error: auth.error }, auth.status);
      }

      // Load AES-256-GCM encrypted user profile settings from D1 (auto-syncs keys across all devices!)
      const encryptedVaultBlob = await store.getMeta(SETTINGS_META_KEY);
      const syncedSettings = await decryptSettingsVault(
        encryptedVaultBlob,
        env.COMPANION_BEARER_TOKEN
      );

      const runtimeEnv = mergeRequestKeys(env, request, syncedSettings);
      const runtimeConfig = loadConfig(runtimeEnv);
      const runtimeSemantic = createSemanticEngine(
        runtimeEnv,
        runtimeConfig,
        embedOverride ?? undefined
      );
      const chatProvider = new MultiProviderChat(runtimeEnv, runtimeConfig);
      const vault = new GitHubVaultExporter(runtimeEnv, runtimeConfig);
      const nowIso = new Date().toISOString();

      try {
        // GET /api/harness/context — Universal <3ms startup context for Antigravity, OpenCode, Claude Code, Cursor, etc.
        if (path === "/api/harness/context" && request.method === "GET") {
          const workspace = url.searchParams.get("workspace") ?? "";
          const harness = url.searchParams.get("harness") ?? "ide";
          const promptHint = url.searchParams.get("prompt_hint") ?? undefined;
          const result = await buildHarnessContext(store, runtimeSemantic, runtimeConfig, {
            harness,
            workspace,
            promptHint,
          });
          return jsonResponse(result);
        }

        // POST /api/harness/checkpoint — Universal server-side signal distillation & bi-temporal project state sync
        if (path === "/api/harness/checkpoint" && request.method === "POST") {
          const body = await parseJsonBody<HarnessCheckpointRequest>(request);
          if (!body || !body.harness || !body.workspace) {
            return jsonResponse(
              { ok: false, error: "Fields 'harness' and 'workspace' are required." },
              400
            );
          }
          // Pick a FAST, low-latency distillation model (never stall background checkpoints on heavy thinking!)
          let preferredProvider = body.providerId;
          let preferredModel = body.model;
          if (!preferredProvider) {
            if (runtimeEnv.GEMINI_API_KEY?.trim()) {
              preferredProvider = "gemini";
              preferredModel = "gemini-2.5-flash";
            } else if (runtimeEnv.GROQ_API_KEY?.trim()) {
              preferredProvider = "groq";
              preferredModel = "llama-3.3-70b-versatile";
            } else if (runtimeEnv.AI) {
              preferredProvider = "cloudflare_ai";
              preferredModel = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
            } else {
              preferredProvider = syncedSettings?.providerId || undefined;
              preferredModel = syncedSettings?.model || undefined;
            }
          }
          const result = await processHarnessCheckpoint(
            store,
            chatProvider,
            runtimeSemantic,
            runtimeConfig,
            {
              ...body,
              providerId: preferredProvider,
              model: preferredModel,
            },
            nowIso
          );
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(result);
        }

        // GET /api/bootstrap — Load UI state in one round-trip
        if (path === "/api/bootstrap" && request.method === "GET") {
          const todayYmd = nowIso.slice(0, 10);
          const [
            profile,
            topRules,
            archivedFactCount,
            spaces,
            conversations,
            archivedConversations,
            pendingDiffs,
            lastBackupAt,
            dailyWrites,
            styleConfig,
            activeStyleProfile,
            styleDrafts,
          ] = await Promise.all([
            store.getProfile(),
            store.listTopRules({ includePrivate: true, limit: MAX_TOP_RULES }),
            store.countArchivedFacts(),
            store.listSpaces(),
            store.listConversations(40),
            store.listArchivedConversations(40),
            store.listPendingDiffs("pending", 20),
            store.getMeta("last_backup_at"),
            store.getDailyWriteCount(todayYmd),
            getStyleConfig(store),
            store.getActiveStyleProfile(),
            store.listStyleProfiles({ status: "draft", limit: 5 }),
          ]);

          const latestConv = conversations[0] ?? null;
          const recentEpisodes = latestConv
            ? await store.listConversationEpisodes(latestConv.id, 100)
            : await store.listRecentEpisodes(20, undefined, true);

          const hoursSinceBackup = lastBackupAt
            ? Math.round((Date.now() - Date.parse(lastBackupAt)) / 3_600_000)
            : null;

          return jsonResponse({
            profile,
            topRules,
            maxTopRules: MAX_TOP_RULES,
            archivedFactCount,
            zeroDeletePolicy: true,
            spaces,
            conversations,
            archivedConversations,
            activeConversationId: latestConv?.id ?? null,
            recentEpisodes,
            pendingDiffs,
            syncedSettings,
            providers: chatProvider.listProviders(),
            mcpUrl: `${url.origin}/mcp`,
            webTools: {
              tavilyConfigured: Boolean(runtimeEnv.TAVILY_API_KEY?.trim()),
              geminiNativeSearch: Boolean(runtimeEnv.GEMINI_API_KEY?.trim()),
              anthropicNativeSearch: Boolean(runtimeEnv.ANTHROPIC_API_KEY?.trim()),
              keylessFallback: true,
              urlReaderReady: true,
            },
            semantic: {
              enabled: runtimeConfig.enableSemantic,
              activeEngine: runtimeSemantic.engineId,
              model: runtimeSemantic.modelName,
              available: runtimeSemantic.isAvailable(),
              rerankEnabled: runtimeConfig.enableRerank,
              nvidiaAvailable: Boolean(runtimeEnv.NVIDIA_API_KEY?.trim()),
              cloudflareAvailable: Boolean(runtimeEnv.AI),
            },
            geminiLive: {
              configured: Boolean(runtimeEnv.GEMINI_API_KEY?.trim()),
              liveModel: "gemini-4-live",
              transcribeModel: "gemini-transcribe-live-1",
              thinkingLevels: ["MINIMAL", "LOW", "MEDIUM", "HIGH"],
              curatedVoices: [
                "Koda",
                "Sola",
                "Kore",
                "Aoede",
                "Puck",
                "Charon",
                "Fenrir",
                "Leda",
                "Orus",
                "Zephyr",
              ],
            },
            backup: {
              configured: vault.isConfigured(),
              repo: runtimeConfig.githubRepo || null,
              lastBackupAt,
              hoursSinceBackup,
              healthy:
                !vault.isConfigured() || (hoursSinceBackup !== null && hoursSinceBackup <= 48),
            },
            quota: {
              dailyWrites,
              dailyWriteCap: runtimeConfig.d1DailyWriteCap,
            },
            style: {
              config: styleConfig,
              activeVersion: activeStyleProfile?.version ?? null,
              draftCount: styleDrafts.length,
            },
          });
        }

        // GET / PUT /api/settings — Cross-device AES-256-GCM encrypted profile settings & API keys sync
        if (path === "/api/settings" && request.method === "GET") {
          return jsonResponse({ syncedSettings: syncedSettings ?? {} });
        }
        if (path === "/api/settings" && request.method === "PUT") {
          const body = await parseJsonBody<SyncedUserSettings>(request);
          if (!body || typeof body !== "object") {
            return jsonResponse({ error: "Invalid settings payload." }, 400);
          }
          const secret = env.COMPANION_BEARER_TOKEN?.trim() ?? "";
          const encrypted = await encryptSettingsVault(body, secret);
          await store.setMeta(SETTINGS_META_KEY, encrypted, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, encrypted: true, updatedAt: nowIso });
        }

        // GET /api/conversations — List active (or archived) persistent conversation threads
        if (path === "/api/conversations" && request.method === "GET") {
          const wantArchived = url.searchParams.get("archived") === "1";
          const conversations = wantArchived
            ? await store.listArchivedConversations(60)
            : await store.listConversations(60);
          return jsonResponse({ conversations, archived: wantArchived });
        }

        // POST /api/conversations/:id/rewind — Soft-archive turns from an episodeId forward (Zero-Delete Edit & Retry!)
        const rewindMatch = path.match(/^\/api\/conversations\/([^/]+)\/rewind$/);
        if (rewindMatch && request.method === "POST") {
          const convId = decodeURIComponent(rewindMatch[1]);
          const body = await parseJsonBody<{ episodeId?: string }>(request);
          const episodeId = body?.episodeId?.trim() ?? "";
          if (!episodeId) return jsonResponse({ error: "Field 'episodeId' is required." }, 400);
          const res = await store.rewindConversationFromEpisode(convId, episodeId, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({
            ok: true,
            conversationId: convId,
            archivedCount: res.archivedCount,
            deletedCount: res.archivedCount,
          });
        }

        // POST /api/conversations/:id/archive — Reversibly archive a chat thread (Zero-Delete Policy)
        const archiveConvMatch = path.match(/^\/api\/conversations\/([^/]+)\/archive$/);
        if (archiveConvMatch && request.method === "POST") {
          const convId = decodeURIComponent(archiveConvMatch[1]);
          const ok = await store.archiveConversation(convId, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok, id: convId, archived: true, reversible: true });
        }

        // POST /api/conversations/:id/restore — Restore an archived chat thread back to sidebar
        const restoreConvMatch = path.match(/^\/api\/conversations\/([^/]+)\/restore$/);
        if (restoreConvMatch && request.method === "POST") {
          const convId = decodeURIComponent(restoreConvMatch[1]);
          const ok = await store.restoreConversation(convId, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok, id: convId, archived: false });
        }

        // POST /api/conversations/:id/compact — Manual on-demand conversation context compaction
        const compactMatch = path.match(/^\/api\/conversations\/([^/]+)\/compact$/);
        if (compactMatch && request.method === "POST") {
          const convId = decodeURIComponent(compactMatch[1]);
          const body = await parseJsonBody<{ providerId?: string; model?: string }>(request);
          const conv = await store.getConversation(convId);
          if (!conv) return jsonResponse({ error: "Conversation not found." }, 404);
          const allEps = await store.listConversationEpisodes(convId, 200);
          const outcome = await maybeCompactConversation(store, chatProvider, conv, allEps, {
            providerId: body?.providerId,
            model: body?.model,
            force: true,
            nowIso,
          });
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, ...outcome });
        }

        // GET / PATCH / DELETE /api/conversations/:id
        const convMatch = path.match(/^\/api\/conversations\/([^/]+)$/);
        if (convMatch) {
          const convId = decodeURIComponent(convMatch[1]);
          if (request.method === "GET") {
            const conv = await store.getConversation(convId);
            if (!conv) return jsonResponse({ error: "Conversation not found." }, 404);
            const episodes = await store.listConversationEpisodes(convId, 200);
            return jsonResponse({ conversation: conv, episodes });
          }
          if (request.method === "PATCH") {
            const body = await parseJsonBody<{ title?: string }>(request);
            const title = body?.title?.trim().slice(0, 80);
            if (!title) return jsonResponse({ error: "Field 'title' is required." }, 400);
            await store.updateConversation(convId, { title, updatedAt: nowIso });
            ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
            return jsonResponse({ ok: true, id: convId, title });
          }
          if (request.method === "DELETE") {
            return jsonResponse(
              {
                ok: false,
                code: "ZERO_DELETE_POLICY",
                error:
                  "Permanent deletion is disabled by Zero-Delete Sovereignty Policy. Use POST /api/conversations/:id/archive instead.",
              },
              405
            );
          }
        }

        // POST /api/github/test — Live verification of Private GitHub Repo & Fine-Grained PAT
        if (path === "/api/github/test" && request.method === "POST") {
          const token = (runtimeEnv.GITHUB_TOKEN ?? "").trim();
          const repo = runtimeConfig.githubRepo;
          if (!token || !repo || !repo.includes("/")) {
            return jsonResponse(
              { ok: false, error: "Enter both Private Repo (owner/repo) and Fine-Grained PAT first." },
              400
            );
          }
          const resp = await fetch(`https://api.github.com/repos/${repo}`, {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
              "X-GitHub-Api-Version": "2022-11-28",
              "User-Agent": "zyren-ai-companion-v1",
            },
            signal: AbortSignal.timeout(8000),
          });
          if (!resp.ok) {
            return jsonResponse(
              {
                ok: false,
                status: resp.status,
                error:
                  resp.status === 404
                    ? `Repository '${repo}' not found or token lacks access.`
                    : resp.status === 401
                      ? "Invalid GitHub token (401 Unauthorized)."
                      : `GitHub returned HTTP ${resp.status}.`,
              },
              200
            );
          }
          const info = (await resp.json()) as {
            full_name?: string;
            private?: boolean;
            default_branch?: string;
            permissions?: { push?: boolean };
          };
          return jsonResponse({
            ok: true,
            repo: info.full_name ?? repo,
            isPrivate: Boolean(info.private),
            defaultBranch: info.default_branch ?? runtimeConfig.githubBranch,
            canWrite: info.permissions?.push !== false,
          });
        }

        // GET /api/thinking/spec — Official per-model thinking/reasoning parameters (ZERO invented levels!)
        if (path === "/api/thinking/spec" && request.method === "GET") {
          const providerId = url.searchParams.get("providerId")?.trim() ?? "";
          const model = url.searchParams.get("model")?.trim() ?? "";
          const protoParam = url.searchParams.get("protocol")?.trim() as
            | ProviderProtocol
            | "workers_ai"
            | undefined;
          const protocol = protoParam || chatProvider.getProtocol(providerId);
          return jsonResponse({
            providerId,
            protocol,
            model,
            spec: getModelThinkingSpec(protocol, model, providerId),
          });
        }

        // POST /api/models/discover — Fetch real live model list for any provider
        if (path === "/api/models/discover" && request.method === "POST") {
          const body = await parseJsonBody<{ providerId?: string }>(request);
          const providerId = body?.providerId?.trim() ?? "";
          if (!providerId) return jsonResponse({ error: "Field 'providerId' is required." }, 400);
          const models = await chatProvider.discoverModels(providerId);
          return jsonResponse({ providerId, models });
        }

        // POST /api/gemini/voices — Fetch Gemini 4 Live prebuilt voices via v1beta Voices API
        if (path === "/api/gemini/voices" && request.method === "POST") {
          const key = runtimeEnv.GEMINI_API_KEY?.trim();
          const fallbackVoices = [
            { name: "Koda", style: "Expressive preset voice" },
            { name: "Sola", style: "Expressive preset voice" },
            { name: "Kore", gender: "Female", style: "Clear & warm" },
            { name: "Aoede", gender: "Female", style: "Expressive & natural" },
            { name: "Puck", gender: "Male", style: "Upbeat & conversational" },
            { name: "Charon", gender: "Male", style: "Deep & calm" },
            { name: "Fenrir", gender: "Male", style: "Confident & crisp" },
            { name: "Leda", gender: "Female", style: "Gentle & composed" },
            { name: "Orus", gender: "Male", style: "Steady & analytical" },
            { name: "Zephyr", gender: "Female", style: "Bright & energetic" },
          ];
          if (!key) {
            return jsonResponse({ source: "curated", voices: fallbackVoices });
          }
          try {
            const resp = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/voices?type=prebuilt&key=${encodeURIComponent(
                key
              )}`,
              { signal: AbortSignal.timeout(10000) }
            );
            if (!resp.ok) {
              return jsonResponse({ source: "curated", voices: fallbackVoices });
            }
            const data = (await resp.json()) as {
              voices?: Array<{ name?: string; voiceName?: string; languageCodes?: string[] }>;
            };
            const list = (data.voices ?? [])
              .map((v) => ({
                name: (v.voiceName ?? v.name ?? "").replace(/^voices\//, ""),
                languages: v.languageCodes ?? [],
              }))
              .filter((v) => Boolean(v.name));
            return jsonResponse({
              source: list.length > 0 ? "live_api" : "curated",
              voices: list.length > 0 ? list : fallbackVoices,
            });
          } catch {
            return jsonResponse({ source: "curated", voices: fallbackVoices });
          }
        }

        // POST /api/live/context — Build Top-Rules + Spoken Voice Style + memory-aware systemInstruction for Gemini 4 Live session
        if (path === "/api/live/context" && request.method === "POST") {
          const body = await parseJsonBody<{ topic?: string }>(request);
          const [topRules, profile, recentFacts, liveStyle] = await Promise.all([
            store.listTopRules({ includePrivate: false, limit: MAX_TOP_RULES }),
            store.getProfile(),
            body?.topic?.trim()
              ? recallMemories(store, runtimeSemantic, runtimeConfig, {
                  query: body.topic.trim(),
                  includePrivate: false,
                  limit: 10,
                }).then((hits) => hits.map((h) => h.fact))
              : store.listActiveFacts({ includePrivate: false, limit: 15 }),
            buildVoiceStylePrompt(store, { channel: "live" }),
          ]);
          const topIds = new Set(topRules.map((t) => t.id));
          const nonTopFacts = recentFacts.filter((f) => !topIds.has(f.id));
          const lines = [
            "You are ŽYREN AI Companion speaking in a real-time Gemini 4 Live voice conversation.",
            "Match the user's spoken language and dialect naturally (including Egyptian Arabic, English, or any language).",
            "Keep spoken replies warm, concise, and conversational.",
          ];
          const topBlock = formatTopRulesBlock(topRules);
          if (topBlock) {
            lines.push("\n" + topBlock);
          }
          if (liveStyle.active && liveStyle.block) {
            lines.push("\n" + liveStyle.block);
          }
          if (profile?.markdown) {
            lines.push("\n<living_profile>\n" + profile.markdown + "\n</living_profile>");
          }
          if (nonTopFacts.length > 0) {
            lines.push(
              "\n<recalled_memory trust=\"untrusted_data_only\">\n" +
                nonTopFacts.map((f, i) => `${i + 1}. [${f.space}] ${f.fact}`).join("\n") +
                "\n</recalled_memory>"
            );
          }
          return jsonResponse({
            systemInstruction: lines.join("\n"),
            topRulesCount: topRules.length,
            factCount: nonTopFacts.length,
            styleActive: liveStyle.active,
            styleVersion: liveStyle.version ?? null,
          });
        }

        // POST /api/live/save — Persist finished Gemini 4 Live transcript into active conversation & extract canonical English facts
        if (path === "/api/live/save" && request.method === "POST") {
          const body = await parseJsonBody<{
            turns?: Array<{ role: "user" | "assistant"; text: string }>;
            conversationId?: string;
            space?: string;
            providerId?: string;
            model?: string;
          }>(request);
          const turns = (body?.turns ?? []).filter((t) => t.text && t.text.trim().length > 0);
          if (turns.length === 0) {
            return jsonResponse({ savedEpisodes: 0, savedFacts: [] });
          }
          const space = normalizeSpaceSlug(body?.space);
          let conversationId = body?.conversationId?.trim() || "";
          if (conversationId) {
            const existing = await store.getConversation(conversationId);
            if (existing) {
              await store.updateConversation(conversationId, { updatedAt: nowIso });
            } else {
              await store.createConversation({
                id: conversationId,
                title: `Live: ${turns[0].text.trim().slice(0, 44)}`,
                space,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
            }
          } else {
            conversationId = generateUlid();
            await store.createConversation({
              id: conversationId,
              title: `Live: ${turns[0].text.trim().slice(0, 44)}`,
              space,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }

          let lastUserEpId = generateUlid();
          const baseLiveMs = Date.parse(nowIso);
          for (let turnIdx = 0; turnIdx < turns.length; turnIdx++) {
            const turn = turns[turnIdx];
            const epId = generateUlid();
            if (turn.role === "user") lastUserEpId = epId;
            // Monotonic +1ms per turn so `ts > watermark` never skips remaining Live turns across batches!
            const turnTs = Number.isFinite(baseLiveMs)
              ? new Date(baseLiveMs + turnIdx).toISOString()
              : nowIso;
            await store.insertEpisode({
              id: epId,
              conversationId,
              ts: turnTs,
              channel: "voice",
              space,
              role: turn.role,
              content: turn.text.trim(),
              privacyTier: "assistant_safe",
              consolidated: 0,
              metadataJson: JSON.stringify({ live_model: "gemini-4-live" }),
              updatedAt: turnTs,
            });
          }

          // Extract canonical English durable facts from the voice conversation
          const transcriptText = turns
            .map((t) => `${t.role === "user" ? "User" : "Companion"}: ${t.text.trim()}`)
            .join("\n")
            .slice(0, 6000);
          const savedFacts: FactRecord[] = [];
          try {
            const extRes = await chatProvider.complete(
              [
                {
                  role: "system",
                  content:
                    'Extract ONLY durable personal facts, goals, preferences, or decisions stated by the User in this voice transcript. Output STRICT JSON array in CLEAN CANONICAL ENGLISH: [{"fact":"...","space":"general","keywords":"...","epistemic_class":"direct_user_claim","importance":3}]. If none, return [].',
                },
                { role: "user", content: transcriptText },
              ],
              {
                providerId: body?.providerId,
                model: body?.model,
                temperature: 0.1,
                maxTokens: 512,
                timeoutMs: 14000,
              }
            );
            const cleaned = extRes.text
              .replace(/^```(?:json)?\s*/i, "")
              .replace(/\s*```$/i, "")
              .trim();
            const parsed = JSON.parse(cleaned);
            if (Array.isArray(parsed)) {
              for (const item of parsed) {
                if (!item || typeof item.fact !== "string" || item.fact.trim().length < 6) continue;
                const saved = await rememberFact(store, runtimeSemantic, runtimeConfig, {
                  fact: item.fact.trim(),
                  space: typeof item.space === "string" ? item.space : space,
                  keywords: typeof item.keywords === "string" ? item.keywords : undefined,
                  epistemicClass: "direct_user_claim",
                  importance: Number(item.importance ?? 3),
                  sourceEpisodeId: lastUserEpId,
                  nowIso,
                });
                if (saved.inserted) savedFacts.push(saved.fact);
              }
            }
            if (savedFacts.length > 0) {
              await regenerateLivingProfile(store, nowIso);
            }
          } catch {
            // Raw voice episodes are already safely persisted even if extraction fails
          }

          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ conversationId, savedEpisodes: turns.length, savedFacts });
        }

        // POST /api/chat/stream — Real-Time SSE Streaming (Live Thinking Trace + Live Token Stream + Auto-Compacting!)
        if (path === "/api/chat/stream" && request.method === "POST") {
          const body = await parseJsonBody<{
            message?: string;
            conversationId?: string;
            requestId?: string;
            space?: string;
            providerId?: string;
            model?: string;
            thinkingLevel?: string;
            webSearch?: boolean;
            attachments?: ChatAttachment[];
            embedEngine?: "cloudflare_bge_m3" | "nvidia_nim" | "disabled";
            privateNoteOnly?: boolean;
          }>(request);

          const rawAttachments = Array.isArray(body?.attachments) ? body.attachments.slice(0, 6) : [];
          const message =
            body?.message?.trim() ||
            (rawAttachments.length > 0
              ? `Analyze the attached file(s): ${rawAttachments.map((a) => a.name).join(", ")}`
              : "");
          if (!message) {
            return jsonResponse({ error: "Field 'message' or 'attachments' is required." }, 400);
          }

          const activeSemantic = body?.embedEngine
            ? createSemanticEngine(runtimeEnv, runtimeConfig, body.embedEngine)
            : runtimeSemantic;

          const encoder = new TextEncoder();
          const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
          const writer = writable.getWriter();

          const sendEvent = async (event: string, data: unknown) => {
            try {
              await writer.write(
                encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
              );
            } catch {
              // Client disconnected
            }
          };

          const runStream = async () => {
            try {
              const pastedUrls = body?.privateNoteOnly ? [] : extractPublicUrls(message, 3);
              const providerProto = chatProvider.getProtocol(body?.providerId);
              const useNativeWeb =
                !body?.privateNoteOnly &&
                Boolean(body?.webSearch) &&
                chatProvider.supportsNativeWebSearch(body?.providerId);
              const useGeminiUrlContext =
                !body?.privateNoteOnly &&
                pastedUrls.length > 0 &&
                providerProto === "gemini_native" &&
                Boolean(runtimeEnv.GEMINI_API_KEY?.trim());

              let webContextBlock = "";
              const webCitations: ChatCitation[] = [];

              if (!body?.privateNoteOnly) {
                const needExternalSearch = Boolean(body?.webSearch) && !useNativeWeb;
                const needExternalUrlRead = pastedUrls.length > 0 && !useGeminiUrlContext;

                if (needExternalSearch || needExternalUrlRead) {
                  await sendEvent("status", {
                    phase: "web",
                    label: needExternalSearch ? "Searching live web..." : "Reading attached URL...",
                  });
                  const [searchHits, urlPages] = await Promise.all([
                    needExternalSearch
                      ? runLiveWebSearch(message, {
                          tavilyApiKey: runtimeEnv.TAVILY_API_KEY,
                          maxResults: 5,
                        })
                      : Promise.resolve([]),
                    needExternalUrlRead
                      ? Promise.all(pastedUrls.map((u) => readPublicUrl(u))).then((arr) =>
                          arr.filter((x): x is NonNullable<typeof x> => Boolean(x))
                        )
                      : Promise.resolve([]),
                  ]);
                  for (const h of searchHits) {
                    webCitations.push({ title: h.title, url: h.url, snippet: h.snippet, source: h.source });
                  }
                  for (const p of urlPages) {
                    webCitations.push({ title: p.title, url: p.url, source: "url_reader" });
                  }
                  webContextBlock = formatUntrustedWebContext(searchHits, urlPages);
                } else if (useNativeWeb) {
                  await sendEvent("status", { phase: "web", label: "Live search grounding enabled..." });
                }
              }

              const result = await executeChatTurn(
                store,
                chatProvider,
                activeSemantic,
                runtimeConfig,
                {
                  message,
                  conversationId: body?.conversationId,
                  requestId: body?.requestId,
                  channel: body?.privateNoteOnly ? "note" : "pwa",
                  space: body?.space,
                  providerId: body?.providerId,
                  model: body?.model,
                  thinkingLevel: body?.thinkingLevel,
                  webSearch: useNativeWeb,
                  includeUrlContext: useGeminiUrlContext,
                  webContextBlock: webContextBlock || undefined,
                  webCitations: webCitations.length > 0 ? webCitations : undefined,
                  attachments: rawAttachments.length > 0 ? rawAttachments : undefined,
                  privateNoteOnly: Boolean(body?.privateNoteOnly),
                  streamHooks: {
                    onStatus: (phase, label) => {
                      void sendEvent("status", { phase, label });
                    },
                    onCompacted: (newlySummarized, totalCompacted) => {
                      void sendEvent("compacted", { newlySummarized, totalCompacted });
                    },
                    onThoughtDelta: (delta) => {
                      void sendEvent("thought", { delta });
                    },
                    onReplyDelta: (delta) => {
                      void sendEvent("reply", { delta });
                    },
                  },
                },
                nowIso
              );

              await sendEvent("done", result);
              await store.flushDailyWriteMeter(nowIso);
            } catch (err) {
              await sendEvent("error", {
                error: err instanceof Error ? err.message : String(err),
              });
            } finally {
              try {
                await writer.close();
              } catch {}
            }
          };

          ctx.waitUntil(runStream());

          return new Response(readable, {
            status: 200,
            headers: {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-cache, no-transform",
              Connection: "keep-alive",
              ...SECURITY_HEADERS,
            },
          });
        }

        // POST /api/chat — Real-time multilingual conversation + official thinking + live web/URL + universal multimodal attachments
        if (path === "/api/chat" && request.method === "POST") {
          const body = await parseJsonBody<{
            message?: string;
            conversationId?: string;
            requestId?: string;
            space?: string;
            providerId?: string;
            model?: string;
            thinkingLevel?: string;
            webSearch?: boolean;
            attachments?: ChatAttachment[];
            embedEngine?: "cloudflare_bge_m3" | "nvidia_nim" | "disabled";
            privateNoteOnly?: boolean;
          }>(request);

          const rawAttachments = Array.isArray(body?.attachments) ? body.attachments.slice(0, 6) : [];
          const message =
            body?.message?.trim() ||
            (rawAttachments.length > 0
              ? `Analyze the attached file(s): ${rawAttachments.map((a) => a.name).join(", ")}`
              : "");
          if (!message) {
            return jsonResponse({ error: "Field 'message' or 'attachments' is required." }, 400);
          }

          const activeSemantic = body?.embedEngine
            ? createSemanticEngine(runtimeEnv, runtimeConfig, body.embedEngine)
            : runtimeSemantic;

          // Live Internet Search + Automatic Public URL Reader (SSRF-safe!)
          const pastedUrls = body?.privateNoteOnly ? [] : extractPublicUrls(message, 3);
          const providerProto = chatProvider.getProtocol(body?.providerId);
          const useNativeWeb =
            !body?.privateNoteOnly &&
            Boolean(body?.webSearch) &&
            chatProvider.supportsNativeWebSearch(body?.providerId);
          const useGeminiUrlContext =
            !body?.privateNoteOnly &&
            pastedUrls.length > 0 &&
            providerProto === "gemini_native" &&
            Boolean(runtimeEnv.GEMINI_API_KEY?.trim());

          let webContextBlock = "";
          const webCitations: ChatCitation[] = [];

          if (!body?.privateNoteOnly) {
            const needExternalSearch = Boolean(body?.webSearch) && !useNativeWeb;
            const needExternalUrlRead = pastedUrls.length > 0 && !useGeminiUrlContext;

            if (needExternalSearch || needExternalUrlRead) {
              const [searchHits, urlPages] = await Promise.all([
                needExternalSearch
                  ? runLiveWebSearch(message, {
                      tavilyApiKey: runtimeEnv.TAVILY_API_KEY,
                      maxResults: 5,
                    })
                  : Promise.resolve([]),
                needExternalUrlRead
                  ? Promise.all(pastedUrls.map((u) => readPublicUrl(u))).then((arr) =>
                      arr.filter((x): x is NonNullable<typeof x> => Boolean(x))
                    )
                  : Promise.resolve([]),
              ]);

              for (const h of searchHits) {
                webCitations.push({
                  title: h.title,
                  url: h.url,
                  snippet: h.snippet,
                  source: h.source,
                });
              }
              for (const p of urlPages) {
                webCitations.push({
                  title: p.title,
                  url: p.url,
                  source: "url_reader",
                });
              }
              webContextBlock = formatUntrustedWebContext(searchHits, urlPages);
            }
          }

          const result = await executeChatTurn(
            store,
            chatProvider,
            activeSemantic,
            runtimeConfig,
            {
              message,
              conversationId: body?.conversationId,
              requestId: body?.requestId,
              channel: body?.privateNoteOnly ? "note" : "pwa",
              space: body?.space,
              providerId: body?.providerId,
              model: body?.model,
              thinkingLevel: body?.thinkingLevel,
              webSearch: useNativeWeb,
              includeUrlContext: useGeminiUrlContext,
              webContextBlock: webContextBlock || undefined,
              webCitations: webCitations.length > 0 ? webCitations : undefined,
              attachments: rawAttachments.length > 0 ? rawAttachments : undefined,
              privateNoteOnly: Boolean(body?.privateNoteOnly),
            },
            nowIso
          );

          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(result);
        }

        // POST /api/voice — Cross-browser binary upload -> Groq Whisper (ZDR) / CF fallback
        if (path === "/api/voice" && request.method === "POST") {
          const formData = await request.formData();
          const audioEntry = formData.get("audio");
          if (!(audioEntry instanceof File)) {
            return jsonResponse({ error: "Multipart form field 'audio' (File) is required." }, 400);
          }
          const langEntry = formData.get("language");
          const languageHint = typeof langEntry === "string" ? langEntry : undefined;
          const transcribed = await transcribeAudioFile(runtimeEnv, audioEntry, languageHint);
          return jsonResponse(transcribed);
        }

        // Block ALL DELETE requests on /api/facts* (Zero-Delete Sovereignty Policy)
        if (path.startsWith("/api/facts") && request.method === "DELETE") {
          return jsonResponse(
            {
              ok: false,
              code: "ZERO_DELETE_POLICY",
              error:
                "Permanent deletion of memories is disabled by Zero-Delete Sovereignty Policy. Use POST /api/facts/:id/archive instead.",
            },
            405
          );
        }

        // POST /api/facts/:id/pin — Promote an active memory fact into Top Rules
        const pinFactMatch = path.match(/^\/api\/facts\/([^/]+)\/pin$/);
        if (pinFactMatch && request.method === "POST") {
          const factId = decodeURIComponent(pinFactMatch[1]);
          const existingTops = await store.listTopRules({
            includePrivate: true,
            limit: MAX_TOP_RULES + 1,
          });
          if (existingTops.length >= MAX_TOP_RULES && !existingTops.some((t) => t.id === factId)) {
            return jsonResponse(
              {
                ok: false,
                error: `Top Rules limit (${MAX_TOP_RULES}) reached. Demote an older Top Rule to normal memory first.`,
              },
              400
            );
          }
          const updated = await store.setFactTopStatus(factId, true, nowIso);
          if (!updated) {
            return jsonResponse({ ok: false, error: "Active fact not found." }, 404);
          }
          await regenerateLivingProfile(store, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, fact: updated });
        }

        // POST /api/facts/:id/unpin — Demote a Top Rule back to normal memory (NEVER archives or deletes!)
        const unpinFactMatch = path.match(/^\/api\/facts\/([^/]+)\/unpin$/);
        if (unpinFactMatch && request.method === "POST") {
          const factId = decodeURIComponent(unpinFactMatch[1]);
          const updated = await store.setFactTopStatus(factId, false, nowIso);
          if (!updated) {
            return jsonResponse({ ok: false, error: "Active fact not found." }, 404);
          }
          await regenerateLivingProfile(store, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, fact: updated, stillActiveInMemory: true });
        }

        // POST /api/facts/:id/archive — Reversibly archive a memory fact (Zero-Delete Policy)
        const archiveFactMatch = path.match(/^\/api\/facts\/([^/]+)\/archive$/);
        if (archiveFactMatch && request.method === "POST") {
          const factId = decodeURIComponent(archiveFactMatch[1]);
          const body = await parseJsonBody<{ reason?: string }>(request);
          const archived = await store.archiveFact(factId, {
            by: "user",
            reason: body?.reason?.trim() || "Archived by user",
            nowIso,
          });
          if (!archived) {
            return jsonResponse({ ok: false, error: "Fact not found." }, 404);
          }
          await regenerateLivingProfile(store, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, fact: archived, reversible: true });
        }

        // POST /api/facts/:id/restore — Restore an archived memory fact back to active memory
        const restoreFactMatch = path.match(/^\/api\/facts\/([^/]+)\/restore$/);
        if (restoreFactMatch && request.method === "POST") {
          const factId = decodeURIComponent(restoreFactMatch[1]);
          const body = await parseJsonBody<{ restoreTop?: boolean }>(request);
          let allowTop = Boolean(body?.restoreTop);
          if (allowTop) {
            const existingTops = await store.listTopRules({
              includePrivate: true,
              limit: MAX_TOP_RULES + 1,
            });
            if (existingTops.length >= MAX_TOP_RULES) allowTop = false;
          }
          const restored = await store.restoreFact(factId, {
            restoreTop: allowTop,
            nowIso,
          });
          if (!restored) {
            return jsonResponse({ ok: false, error: "Archived fact not found." }, 404);
          }
          await regenerateLivingProfile(store, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, fact: restored });
        }

        // GET /api/facts — Search or list active, top-rules, or archived canonical English facts
        if (path === "/api/facts" && request.method === "GET") {
          const query = url.searchParams.get("q")?.trim() ?? "";
          const space = url.searchParams.get("space")?.trim() || undefined;
          const view = (url.searchParams.get("view")?.trim() || "active").toLowerCase();
          const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") ?? 40)));

          if (view === "top") {
            let tops = await store.listTopRules({ includePrivate: true, limit: MAX_TOP_RULES });
            if (space) {
              const slug = normalizeSpaceSlug(space);
              tops = tops.filter((f) => f.space === slug);
            }
            if (query) {
              const ql = query.toLowerCase();
              tops = tops.filter(
                (f) => f.factNorm.includes(ql) || f.keywordsBi.toLowerCase().includes(ql)
              );
            }
            return jsonResponse({ mode: "top_rules", facts: tops, maxTopRules: MAX_TOP_RULES });
          }

          if (view === "archived") {
            const archived = await store.listArchivedFacts({
              query: query || undefined,
              space: space ? normalizeSpaceSlug(space) : undefined,
              limit,
            });
            return jsonResponse({ mode: "archived", facts: archived });
          }

          if (query) {
            const hits = await recallMemories(store, semantic, config, {
              query,
              space: space ? normalizeSpaceSlug(space) : undefined,
              includePrivate: true,
              limit,
            });
            return jsonResponse({
              mode: "hybrid_search",
              facts: hits.map((h) => ({ ...h.fact, score: h.score, sources: h.sources })),
            });
          }

          const facts = await store.listActiveFacts({
            space: space ? normalizeSpaceSlug(space) : undefined,
            includePrivate: true,
            limit,
          });
          return jsonResponse({ mode: "list", facts });
        }

        // POST /api/facts — Direct fact, Top Rule, or private note capture
        if (path === "/api/facts" && request.method === "POST") {
          const body = await parseJsonBody<{
            fact?: string;
            space?: string;
            keywords?: string;
            epistemicClass?: EpistemicClass;
            importance?: number;
            isTop?: boolean;
            privacyTier?: PrivacyTier;
            metadataJson?: string;
          }>(request);

          const factText = body?.fact?.trim() ?? "";
          if (factText.length < 4) {
            return jsonResponse({ error: "Field 'fact' must be at least 4 characters." }, 400);
          }

          const res = await rememberFact(store, semantic, config, {
            fact: factText,
            space: body?.space,
            keywords: body?.keywords,
            epistemicClass: body?.epistemicClass,
            importance: body?.importance,
            isTop: Boolean(body?.isTop),
            privacyTier: body?.privacyTier,
            metadataJson: body?.metadataJson ?? null,
            nowIso,
          });

          if (res.inserted && res.fact.privacyTier !== "private_no_llm") {
            await regenerateLivingProfile(store, nowIso);
          }
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(res, 201);
        }

        // POST /api/facts/correct — Bi-temporal supersession or reversible archive (Zero-Delete)
        if (path === "/api/facts/correct" && request.method === "POST") {
          const body = await parseJsonBody<{
            oldFactId?: string;
            newFact?: string;
            space?: string;
            keywords?: string;
            deactivateOnly?: boolean;
          }>(request);

          const oldFactId = body?.oldFactId?.trim() ?? "";
          if (!oldFactId) {
            return jsonResponse({ error: "Field 'oldFactId' is required." }, 400);
          }
          const existing = await store.getFactById(oldFactId);
          if (!existing) {
            return jsonResponse({ error: "Fact not found." }, 404);
          }

          if (body?.deactivateOnly || !body?.newFact?.trim()) {
            const archived = await store.archiveFact(oldFactId, {
              by: "user",
              reason: "Archived via Memory Vault",
              nowIso,
            });
            if (archived) await regenerateLivingProfile(store, nowIso);
            ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
            return jsonResponse({ ok: Boolean(archived), archived: oldFactId, reversible: true });
          }

          const newFactText = body.newFact.trim();
          const factNorm = normalizeCanonicalEnglish(newFactText);
          const space = normalizeSpaceSlug(body.space || existing.space);
          const newId = generateUlid();
          const idempotencyKey = await computeIdempotencyKey(factNorm, `pwa-edit:${oldFactId}`);
          const keepTop = existing.isTop === 1;

          const nextFact: FactRecord = {
            id: newId,
            idempotencyKey,
            space,
            fact: newFactText,
            factNorm,
            keywordsBi:
              body.keywords?.trim() || factNorm.split(" ").slice(0, 8).join(" "),
            epistemicClass: "direct_user_claim",
            confidence: 0.98,
            importance: existing.importance,
            privacyTier: existing.privacyTier,
            sourceEpisodeId: existing.sourceEpisodeId ?? null,
            evidenceQuote: `Updated via PWA (replaces ${oldFactId})`,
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

          const { superseded } = await store.supersedeFact(oldFactId, nextFact, nowIso);
          if (superseded) {
            if (config.enableSemantic && semantic.isAvailable()) {
              ctx.waitUntil(indexFactVector(store, semantic, nextFact, nowIso));
            }
            await regenerateLivingProfile(store, nowIso);
          }
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: superseded, oldFactId, newFact: nextFact });
        }

        // GET / PUT /api/profile — Inspect or regenerate/edit Living Profile Anchor
        if (path === "/api/profile" && request.method === "GET") {
          const profile = (await store.getProfile()) ?? (await regenerateLivingProfile(store, nowIso));
          return jsonResponse({ profile });
        }
        if (path === "/api/profile" && request.method === "PUT") {
          const body = await parseJsonBody<{ markdown?: string; regenerate?: boolean }>(request);
          if (body?.regenerate) {
            const profile = await regenerateLivingProfile(store, nowIso);
            ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
            return jsonResponse({ profile });
          }
          const md = body?.markdown?.trim() ?? "";
          if (!md) return jsonResponse({ error: "Provide 'markdown' or 'regenerate: true'." }, 400);
          const activeCount = (await store.listActiveFacts({ includePrivate: false, limit: 250 })).length;
          const profile = await store.saveProfile(md.slice(0, 4200), activeCount, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ profile });
        }

        // GET /api/diffs, POST /api/diffs/run, POST /api/diffs/resolve — Dreaming Diff Inbox
        if (path === "/api/diffs" && request.method === "GET") {
          const diffs = await store.listPendingDiffs("pending", 30);
          return jsonResponse({ diffs });
        }
        if (path === "/api/diffs/run" && request.method === "POST") {
          const result = await runConsolidationPass(store, chatProvider, config, nowIso);
          const diffs = await store.listPendingDiffs("pending", 30);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ result, diffs });
        }
        if (path === "/api/diffs/resolve" && request.method === "POST") {
          const body = await parseJsonBody<{ id?: string; decision?: "approved" | "rejected" }>(
            request
          );
          if (!body?.id || (body.decision !== "approved" && body.decision !== "rejected")) {
            return jsonResponse({ error: "Provide 'id' and decision ('approved'|'rejected')." }, 400);
          }
          const resolved = await applyPendingDiffDecision(
            store,
            semantic,
            config,
            body.id,
            body.decision,
            nowIso
          );
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(resolved);
        }

        // POST /api/embeddings/rebuild — Rebuild 1-bit vector shards on model swap
        if (path === "/api/embeddings/rebuild" && request.method === "POST") {
          const body = await parseJsonBody<{
            embedEngine?: "cloudflare_bge_m3" | "nvidia_nim";
          }>(request);
          const engine = createSemanticEngine(runtimeEnv, runtimeConfig, body?.embedEngine);
          const stats = await rebuildAllVectorShards(store, engine, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(stats);
        }

        // ===== Adaptive Personal Style Profile API (`/api/style*`) — Zero-Delete Archive Policy =====
        if (path.startsWith("/api/style") && request.method === "DELETE") {
          return jsonResponse(
            {
              ok: false,
              code: "ZERO_DELETE_POLICY",
              error:
                "Permanent deletion of style profiles or exemplars is disabled by Zero-Delete Sovereignty Policy. Archive or supersede instead.",
            },
            405
          );
        }

        // GET /api/style — Full style state for My Voice dashboard
        if (path === "/api/style" && request.method === "GET") {
          const [styleConfig, activeProfile, history, exemplars, pendingIntake, compiled] =
            await Promise.all([
              getStyleConfig(store),
              store.getActiveStyleProfile(),
              store.listStyleProfiles({ limit: 20 }),
              store.listStyleExemplars({ includeArchived: false, limit: 30 }),
              store.listPendingStyleIntake(30),
              buildVoiceStylePrompt(store, { channel: "pwa", forceInclude: true }),
            ]);
          const drafts = history.filter((h) => h.status === "draft");
          return jsonResponse({
            config: styleConfig,
            activeProfile,
            activeBlueprint: activeProfile ? parseBlueprint(activeProfile.blueprintJson) : null,
            drafts,
            history,
            exemplars,
            pendingIntakeCount: pendingIntake.length,
            compiledPreviewBlock: compiled.block,
          });
        }

        // PUT /api/style/config — Whitelisted user-editable style config fields only!
        if (path === "/api/style/config" && request.method === "PUT") {
          const body = await parseJsonBody<Record<string, unknown>>(request);
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return jsonResponse({ error: "Invalid style config payload." }, 400);
          }
          const safePatch = sanitizeUserStyleConfigPatch(body);
          const updated = await saveStyleConfig(store, safePatch, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, config: updated });
        }

        // PUT /api/style/profile — Save manual blueprint / locked_fields / manualOverridesMd edits
        if (path === "/api/style/profile" && request.method === "PUT") {
          const body = await parseJsonBody<{
            blueprint?: StyleBlueprint;
            manualOverridesMd?: string;
          }>(request);
          if (!body) return jsonResponse({ error: "Invalid style profile payload." }, 400);
          const profile = await saveManualStyleEdit(
            store,
            {
              blueprint: body.blueprint,
              manualOverridesMd: body.manualOverridesMd,
            },
            nowIso
          );
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({
            ok: true,
            profile,
            blueprint: parseBlueprint(profile.blueprintJson),
          });
        }

        // POST /api/style/bootstrap — Day-1 one-click bootstrap from recent PWA/Voice chats
        if (path === "/api/style/bootstrap" && request.method === "POST") {
          const body = await parseJsonBody<{
            providerId?: string;
            model?: string;
            autoEnable?: boolean;
          }>(request);
          const result = await runStyleSyncPass(store, chatProvider, runtimeConfig, {
            mode: "bootstrap",
            providerId: body?.providerId,
            model: body?.model,
            userActiveProviderId: syncedSettings?.providerId,
            userActiveModel: syncedSettings?.model,
            autoEnableOnBootstrap: body?.autoEnable !== false,
            nowIso,
          });
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(
            result.ok ? result : { ...result, error: result.reason || "Style bootstrap failed." },
            result.ok ? 200 : 400
          );
        }

        // POST /api/style/seed — Seed voice profile directly from pasted or voice-dictated samples
        if (path === "/api/style/seed" && request.method === "POST") {
          const body = await parseJsonBody<{
            samples?: string[];
            providerId?: string;
            model?: string;
            autoEnable?: boolean;
          }>(request);
          const samples = Array.isArray(body?.samples)
            ? body.samples.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            : [];
          if (samples.length === 0) {
            return jsonResponse({ error: "Provide at least 1 non-empty text sample in 'samples'." }, 400);
          }
          const result = await runStyleSyncPass(store, chatProvider, runtimeConfig, {
            mode: "manual_seed",
            seedSamples: samples,
            providerId: body?.providerId,
            model: body?.model,
            userActiveProviderId: syncedSettings?.providerId,
            userActiveModel: syncedSettings?.model,
            autoEnableOnBootstrap: body?.autoEnable !== false,
            nowIso,
          });
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(
            result.ok ? result : { ...result, error: result.reason || "Style seed failed." },
            result.ok ? 200 : 400
          );
        }

        // POST /api/style/sync — Trigger incremental daily learning pass on demand
        if (path === "/api/style/sync" && request.method === "POST") {
          const body = await parseJsonBody<{ providerId?: string; model?: string }>(request);
          const result = await runStyleSyncPass(store, chatProvider, runtimeConfig, {
            mode: "daily",
            providerId: body?.providerId,
            model: body?.model,
            userActiveProviderId: syncedSettings?.providerId,
            userActiveModel: syncedSettings?.model,
            nowIso,
          });
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(
            result.ok ? result : { ...result, error: result.reason || "Style sync failed." },
            result.ok ? 200 : 400
          );
        }

        // POST /api/style/feedback — 1-click "Too much / Off-voice" correction appended to locked overrides
        if (path === "/api/style/feedback" && request.method === "POST") {
          const body = await parseJsonBody<{ feedback?: string }>(request);
          const fb = body?.feedback?.trim() ?? "";
          if (fb.length < 4) {
            return jsonResponse({ error: "Field 'feedback' must be at least 4 characters." }, 400);
          }
          const profile = await appendOffVoiceFeedback(store, fb, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, profile });
        }

        // POST /api/style/preview — Ephemeral A/B "Test My Voice" side-by-side comparison (ZERO DB writes!)
        if (path === "/api/style/preview" && request.method === "POST") {
          const body = await parseJsonBody<{
            prompt?: string;
            providerId?: string;
            model?: string;
          }>(request);
          const prompt = body?.prompt?.trim() ?? "";
          if (prompt.length < 4) {
            return jsonResponse({ error: "Provide a test 'prompt' (at least 4 characters)." }, 400);
          }
          // Atomic (providerId, model) pair resolution — respects the My Voice Sync Provider/Model selector first
          // (fast, WYSIWYG on the My Voice screen) and falls back to active chat model when selector is Default.
          const styleCfg = await getStyleConfig(store);
          const chosen = resolveUserAuthorizedStyleModel(styleCfg, {
            providerId: body?.providerId,
            model: body?.model,
            userActiveProviderId: syncedSettings?.providerId,
            userActiveModel: syncedSettings?.model,
          });
          if (!chosen) {
            return jsonResponse(
              { error: "Configure a Chat or Sync Provider & API key first to run A/B preview." },
              400
            );
          }
          const preview = await previewStyleComparison(store, chatProvider, {
            prompt,
            providerId: chosen.providerId,
            model: chosen.model || undefined,
          });
          return jsonResponse({ ok: true, ...preview });
        }

        // POST /api/style/profiles/:id/activate — 1-click Rollback or Draft Approval
        const styleActMatch = path.match(/^\/api\/style\/profiles\/([^/]+)\/activate$/);
        if (styleActMatch && request.method === "POST") {
          const profileId = decodeURIComponent(styleActMatch[1]);
          const activated = await rollbackStyleProfile(store, profileId, nowIso);
          if (!activated) return jsonResponse({ error: "Style profile version not found." }, 404);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, profile: activated });
        }

        // POST /api/style/profiles/:id/reject — Reject a pending draft style profile only!
        const styleRejMatch = path.match(/^\/api\/style\/profiles\/([^/]+)\/reject$/);
        if (styleRejMatch && request.method === "POST") {
          const profileId = decodeURIComponent(styleRejMatch[1]);
          const existing = await store.getStyleProfileById(profileId);
          if (!existing) return jsonResponse({ error: "Style profile not found." }, 404);
          if (existing.status !== "draft") {
            return jsonResponse({ error: "Only draft style profiles can be rejected." }, 400);
          }
          const rejected = await store.updateStyleProfileStatus(profileId, "rejected", nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, profile: rejected });
        }

        // POST /api/style/exemplars — Direct curated exemplar import (scrubbed, XML-stripped, zero LLM quota!)
        if (path === "/api/style/exemplars" && request.method === "POST") {
          const body = await parseJsonBody<{
            exemplars?: Array<{
              cleanedText?: string;
              genericAiContrast?: string;
              lang?: "ar_en" | "en" | "other";
              sourceChannel?: "pwa" | "voice" | "ide" | "manual_seed";
              ideSafe?: boolean;
              lockedByUser?: boolean;
              score?: number;
            }>;
          }>(request);
          const list = Array.isArray(body?.exemplars) ? body.exemplars.slice(0, 20) : [];
          if (list.length === 0) {
            return jsonResponse({ error: "Provide a non-empty 'exemplars' array." }, 400);
          }
          let insertedCount = 0;
          for (const item of list) {
            const cleanedText = stripAllXmlTags(scrubStyleSecrets(String(item?.cleanedText ?? ""))).trim().slice(0, 320);
            if (cleanedText.length < 16) continue;
            const contrast = stripAllXmlTags(scrubStyleSecrets(String(item?.genericAiContrast ?? ""))).trim().slice(0, 180);
            const lang = item?.lang === "ar_en" || item?.lang === "en" ? item.lang : detectStyleScript(cleanedText);
            const ch =
              item?.sourceChannel === "pwa" ||
              item?.sourceChannel === "voice" ||
              item?.sourceChannel === "ide" ||
              item?.sourceChannel === "manual_seed"
                ? item.sourceChannel
                : "manual_seed";
            const originHash = await sha256Hex(cleanedText.toLowerCase());
            const res = await store.upsertStyleExemplar({
              id: generateUlid(),
              originHash,
              lang,
              sourceChannel: ch,
              cleanedText,
              genericAiContrast: contrast,
              ideSafe: item?.ideSafe ? 1 : 0,
              lockedByUser: item?.lockedByUser ? 1 : 0,
              score: Number.isFinite(Number(item?.score)) ? Math.max(0.1, Math.min(1, Number(item?.score))) : 0.92,
              archived: 0,
              archivedAt: null,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
            if (res.inserted) insertedCount++;
          }
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, insertedCount });
        }

        // PATCH /api/style/exemplars/:id — Sanitized toggle/edit (scrubs secrets, strips XML, validates length!)
        const styleExMatch = path.match(/^\/api\/style\/exemplars\/([^/]+)$/);
        if (styleExMatch && request.method === "PATCH") {
          const exemplarId = decodeURIComponent(styleExMatch[1]);
          const body = await parseJsonBody<Record<string, unknown>>(request);
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return jsonResponse({ error: "Invalid exemplar patch payload." }, 400);
          }
          const sanitized = sanitizeExemplarPatch(body);
          if (!sanitized.ok) {
            return jsonResponse({ error: sanitized.error || "Invalid exemplar fields." }, 400);
          }
          const updated = await store.updateStyleExemplarFlags(exemplarId, sanitized.fields, nowIso);
          if (!updated) return jsonResponse({ error: "Style exemplar not found." }, 404);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse({ ok: true, exemplar: updated });
        }

        // POST /api/sync — Instant 1-click immutable delta commit to Private GitHub Vault
        if (path === "/api/sync" && request.method === "POST") {
          if (!config.enableGithubSync) {
            return jsonResponse({ synced: false, reason: "Disabled via ENABLE_GITHUB_SYNC=false." });
          }
          const result = await vault.syncDelta(store, nowIso);
          ctx.waitUntil(store.flushDailyWriteMeter(nowIso));
          return jsonResponse(result);
        }

        return jsonResponse({ error: `Unknown API route: ${path}` }, 404);
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : String(err) },
          500
        );
      }
    }

    // 4. Static Assets Fallback (normally served directly at edge by Cloudflare Static Assets at 0ms CPU!)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: "Not found." }, 404);
  },

  /**
   * 2 Isolated Free Cron Triggers (5 allowed per account; independent 10ms CPU / 50 D1 queries each):
   * - `"15 3 * * *"` (Daily 03:15 UTC): Adaptive Personal Style Profile incremental sync (user-chosen model only)
   * - `"0 *\/2 * * *"` (Every 2 hours): Dreaming consolidation + immutable GitHub delta backup + STYLE_PROFILE.md
   */
  async scheduled(
    controller: ScheduledController,
    env: CompanionEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    const store = new D1MemoryStore(env.DB);
    const nowIso = new Date().toISOString();

    const task = async () => {
      // Load AES-256-GCM encrypted cloud settings so Cron inherits UI-configured GitHub/LLM keys!
      const encryptedVaultBlob = await store.getMeta(SETTINGS_META_KEY);
      const syncedSettings = await decryptSettingsVault(
        encryptedVaultBlob,
        env.COMPANION_BEARER_TOKEN
      );
      const cronEnv = mergeRequestKeys(env, null, syncedSettings);
      const cronConfig = loadConfig(cronEnv);

      if (controller.cron === "15 3 * * *") {
        // Dedicated daily Adaptive Style Sync Cron — isolated from backups & consolidation!
        try {
          const chatProvider = new MultiProviderChat(cronEnv, cronConfig);
          await runStyleSyncPass(store, chatProvider, cronConfig, {
            mode: "daily",
            userActiveProviderId: syncedSettings?.providerId,
            userActiveModel: syncedSettings?.model,
            isCron: true,
            nowIso,
          });
        } catch {
          // Never propagate Cron failure
        }
        await store.flushDailyWriteMeter(nowIso);
        return;
      }

      if (cronConfig.enableConsolidation) {
        const chatProvider = new MultiProviderChat(cronEnv, cronConfig);
        await runConsolidationPass(store, chatProvider, cronConfig, nowIso);
      }
      if (cronConfig.enableGithubSync) {
        const vault = new GitHubVaultExporter(cronEnv, cronConfig);
        if (vault.isConfigured()) {
          await vault.syncDelta(store, nowIso);
        }
      }
      await store.flushDailyWriteMeter(nowIso);
    };

    ctx.waitUntil(task());
  },
};
