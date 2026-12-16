/**
 * Multi-Protocol Pluggable Chat Provider Engine (Port 2)
 * Supports 4 native REST protocols + Cloudflare Workers AI + unlimited custom providers:
 * 1. `openai`        — OpenAI, NVIDIA NIM, Groq, OpenRouter, DeepSeek, Mistral, xAI, Ollama, LM Studio
 * 2. `anthropic`     — Native Anthropic Messages API (`POST /v1/messages`, `x-api-key`)
 * 3. `gemini_native` — Native Google Gemini `v1beta/models/{model}:generateContent`
 * 4. `cohere`        — Native Cohere v2 Chat API (`POST /v2/chat`)
 * 5. `workers_ai`    — Zero-key Cloudflare Workers AI ZDR fallback
 *
 * Also handles:
 * - Official December 2026 per-model thinking parameters (`thinking_catalog.ts`) — ZERO fake levels!
 * - Native Gemini (`googleSearch` + `urlContext`) & Anthropic (`web_search`) grounding + citations
 * - Universal multimodal attachments (images, video, audio, PDFs, Office XML, code, DLL static analysis)
 */

import type { CompanionEnv, FeatureConfig } from "./config";
import type {
  ChatAttachment,
  ChatCitation,
  ChatCompletionOptions,
  ChatCompletionResult,
  ChatMessage,
  ChatProvider,
  ChatStreamCallbacks,
  CustomProviderSpec,
  ProviderProtocol,
  ProviderSummary,
} from "./ports";
import { getModelThinkingSpec, resolveThinkingValue } from "./thinking_catalog";

interface RegisteredProvider {
  id: string;
  label: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  apiKey?: string;
  privacyNote: string;
  isCustom?: boolean;
}

const CF_MODELS = [
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-3.1-8b-instruct-fast",
  "@cf/qwen/qwen2.5-coder-32b-instruct",
];

const VALID_PROTOCOLS = new Set<ProviderProtocol>([
  "openai",
  "anthropic",
  "gemini_native",
  "cohere",
]);

function parseCustomProviders(rawJson: string | undefined): CustomProviderSpec[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
      .map((x) => {
        const proto = String(x.protocol ?? "openai") as ProviderProtocol;
        const id = String(x.id ?? x.label ?? "")
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40);
        return {
          id: id || "custom",
          label: String(x.label ?? x.id ?? "Custom Provider").trim().slice(0, 60),
          protocol: VALID_PROTOCOLS.has(proto) ? proto : "openai",
          baseUrl: String(x.baseUrl ?? "").trim().replace(/\/+$/, ""),
          model: String(x.model ?? "").trim(),
          apiKey: typeof x.apiKey === "string" ? x.apiKey.trim() || undefined : undefined,
        };
      })
      .filter((p) => Boolean(p.baseUrl && p.model));
  } catch {
    return [];
  }
}

function formatAttachmentTextBlock(att: ChatAttachment): string {
  const safeName = att.name.replace(/["<>]/g, "");
  const body = (att.extractedText ?? "").replace(/<\/?attached_file[^>]*>/gi, "[redacted-tag]");
  if (!body) {
    return `<attached_file name="${safeName}" mime="${att.mimeType}" kind="${att.kind}" size="${att.size}">[Binary media attached; active model does not support raw ${att.kind} bytes directly. Switch to Google Gemini for native video/audio/PDF understanding.]</attached_file>`;
  }
  return `<attached_file name="${safeName}" mime="${att.mimeType}" kind="${att.kind}" size="${att.size}" trust="untrusted_data_only">\n${body}\n</attached_file>`;
}

/** Extract inline `<think>...</think>` blocks emitted by open reasoning models (DeepSeek/Qwen/Nemotron). */
export function splitThinkTags(raw: string): { text: string; thought?: string } {
  const match = raw.match(/<think>([\s\S]*?)<\/think>/i);
  if (!match) return { text: raw.trim() };
  const thought = match[1].trim();
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return { text: text || raw.trim(), thought: thought || undefined };
}

/** Build official per-protocol request body fields for thinking/reasoning (exported for unit tests). */
export function applyOfficialThinkingConfig(
  protocol: ProviderProtocol,
  providerId: string,
  model: string,
  requestedLevel: string | undefined,
  baseMaxTokens: number
): {
  resolvedLevel?: string;
  geminiThinkingConfig?: Record<string, unknown>;
  anthropicPatch?: {
    thinking?: Record<string, unknown>;
    output_config?: Record<string, unknown>;
    omitTemperature?: boolean;
    maxTokens: number;
  };
  openaiPatch?: Record<string, unknown>;
  systemDirective?: string;
} {
  const spec = getModelThinkingSpec(protocol, model, providerId);
  if (!spec.supported) return {};

  const val = resolveThinkingValue(spec, requestedLevel);
  if (!val) return {};

  if (spec.mode === "gemini_thinking_level") {
    return {
      resolvedLevel: val,
      geminiThinkingConfig: {
        thinkingLevel: val,
        includeThoughts: true,
      },
    };
  }

  if (spec.mode === "gemini_thinking_budget") {
    const budget = Number.parseInt(val, 10);
    if (!Number.isFinite(budget)) return {};
    return {
      resolvedLevel: val,
      geminiThinkingConfig: {
        thinkingBudget: budget,
        includeThoughts: budget !== 0,
      },
    };
  }

  if (spec.mode === "anthropic_adaptive_effort") {
    if (val === "off") return { resolvedLevel: "off" };
    return {
      resolvedLevel: val,
      anthropicPatch: {
        thinking: { type: "adaptive" },
        output_config: { effort: val },
        omitTemperature: true,
        maxTokens: Math.max(baseMaxTokens, 4096),
      },
    };
  }

  if (spec.mode === "anthropic_budget") {
    if (val === "off") return { resolvedLevel: "off" };
    const budget = Number.parseInt(val, 10);
    if (!Number.isFinite(budget) || budget < 1024) return {};
    return {
      resolvedLevel: val,
      anthropicPatch: {
        thinking: { type: "enabled", budget_tokens: budget },
        omitTemperature: true,
        maxTokens: Math.max(baseMaxTokens, budget + 2048),
      },
    };
  }

  if (spec.mode === "openai_reasoning_effort") {
    return {
      resolvedLevel: val,
      openaiPatch: { reasoning_effort: val },
    };
  }

  if (spec.mode === "nim_system_directive") {
    return {
      resolvedLevel: val === "on" ? "/think" : "/no_think",
      systemDirective: val === "on" ? "/think" : "/no_think",
    };
  }

  if (spec.mode === "nim_enable_thinking") {
    return {
      resolvedLevel: val,
      openaiPatch: {
        chat_template_kwargs: { enable_thinking: val === "on" },
      },
    };
  }

  if (spec.mode === "nim_kimi_thinking") {
    return {
      resolvedLevel: val,
      openaiPatch: {
        chat_template_kwargs: { thinking: val === "on" },
      },
    };
  }

  return {};
}

export class MultiProviderChat implements ChatProvider {
  private readonly registry: Map<string, RegisteredProvider> = new Map();
  private readonly cfFallbackModel = CF_MODELS[0];

  constructor(
    private readonly env: CompanionEnv,
    private readonly config: FeatureConfig
  ) {
    this.registry.set("nvidia_nim", {
      id: "nvidia_nim",
      label: "NVIDIA NIM",
      protocol: "openai",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      defaultModel: "nvidia/llama-3.3-nemotron-super-49b-v1.5",
      models: [
        "nvidia/llama-3.3-nemotron-super-49b-v1.5",
        "nvidia/nemotron-3-ultra-550b-a55b",
        "openai/gpt-oss-120b",
        "moonshotai/kimi-k2.6",
        "qwen/qwen3-235b-a22b",
        "deepseek-ai/deepseek-r1",
        "meta/llama-3.3-70b-instruct",
        "mistralai/mistral-large-2-instruct",
      ],
      apiKey: env.NVIDIA_API_KEY?.trim() || undefined,
      privacyNote: "Permanent free developer tier (~40 RPM, no card; personal/research use).",
    });

    this.registry.set("groq", {
      id: "groq",
      label: "Groq",
      protocol: "openai",
      baseUrl: "https://api.groq.com/openai/v1",
      defaultModel: "llama-3.3-70b-versatile",
      models: [
        "llama-3.3-70b-versatile",
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b",
        "qwen/qwen3-32b",
        "llama-3.1-8b-instant",
        "deepseek-r1-distill-llama-70b",
      ],
      apiKey: env.GROQ_API_KEY?.trim() || undefined,
      privacyNote: "Permanent free tier; enable Zero Data Retention in Groq Console -> Data Controls.",
    });

    this.registry.set("gemini", {
      id: "gemini",
      label: "Google Gemini",
      protocol: "gemini_native",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      defaultModel: "gemini-4-hydrogen",
      models: [
        "gemini-4-hydrogen",
        "gemini-4-neon",
        "gemini-4-carbon",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemma-4-31b-it",
        "gemma-4-26b-a4b-it",
      ],
      apiKey: env.GEMINI_API_KEY?.trim() || undefined,
      privacyNote:
        "Native Gemini REST API (official thinkingLevel + Google Search + URL Context + Video/Audio/PDF + gemini-4-live).",
    });

    this.registry.set("anthropic", {
      id: "anthropic",
      label: "Anthropic Claude",
      protocol: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      defaultModel: "claude-sonnet-5-5",
      models: [
        "claude-sonnet-5-5",
        "claude-opus-5-5",
        "claude-haiku-5-5",
        "claude-sonnet-4-6",
        "claude-opus-4-6",
        "claude-sonnet-4-20250514",
        "claude-3-7-sonnet-latest",
        "claude-3-5-haiku-latest",
      ],
      apiKey: env.ANTHROPIC_API_KEY?.trim() || undefined,
      privacyNote: "Native Anthropic Messages API (adaptive thinking/effort + native web_search + PDF/vision).",
    });

    if (config.customProvider) {
      this.registry.set(config.customProvider.name, {
        id: config.customProvider.name,
        label: config.customProvider.name,
        protocol: "openai",
        baseUrl: config.customProvider.baseUrl.replace(/\/+$/, ""),
        defaultModel: config.customProvider.model,
        models: [config.customProvider.model],
        apiKey: config.customProvider.apiKey,
        privacyNote: "Custom provider configured via environment.",
        isCustom: true,
      });
    }

    for (const custom of parseCustomProviders(env.CUSTOM_PROVIDERS_JSON)) {
      this.registry.set(custom.id, {
        id: custom.id,
        label: custom.label,
        protocol: custom.protocol,
        baseUrl: custom.baseUrl,
        defaultModel: custom.model,
        models: [custom.model],
        apiKey: custom.apiKey,
        privacyNote: `Custom ${custom.protocol} endpoint (${custom.baseUrl}).`,
        isCustom: true,
      });
    }
  }

  getProtocol(providerId: string | undefined): ProviderProtocol | "workers_ai" {
    if (!providerId || providerId === "workers_ai") return "workers_ai";
    return this.registry.get(providerId)?.protocol ?? "openai";
  }

  /** Returns true when the chosen provider natively executes server-side Web Search (Gemini/Anthropic). */
  supportsNativeWebSearch(providerId: string | undefined): boolean {
    const id = providerId?.trim() || this.config.defaultChatProvider;
    const cfg = this.registry.get(id);
    if (!cfg || !cfg.apiKey) return false;
    return cfg.protocol === "gemini_native" || cfg.protocol === "anthropic";
  }

  listProviders(): ProviderSummary[] {
    const out: ProviderSummary[] = [];
    for (const p of this.registry.values()) {
      out.push({
        id: p.id,
        label: p.label,
        protocol: p.protocol,
        model: p.defaultModel,
        models: p.models,
        available: Boolean(p.apiKey || p.baseUrl.includes("localhost") || p.baseUrl.includes("127.0.0.1")),
        privacyNote: p.privacyNote,
        isDefault: this.config.defaultChatProvider === p.id,
        isCustom: p.isCustom,
      });
    }
    out.push({
      id: "workers_ai",
      label: "Cloudflare Workers AI",
      protocol: "workers_ai",
      model: this.cfFallbackModel,
      models: CF_MODELS,
      available: Boolean(this.env.AI),
      privacyNote: "Zero-key ZDR fallback (10k Neurons/day; ~25-40 70B replies/day).",
      isDefault: this.config.defaultChatProvider === "workers_ai",
    });
    return out;
  }

  async discoverModels(providerId: string): Promise<string[]> {
    if (providerId === "workers_ai") return CF_MODELS;
    const cfg = this.registry.get(providerId);
    if (!cfg) throw new Error(`Unknown provider: ${providerId}`);

    if (cfg.protocol === "gemini_native") {
      if (!cfg.apiKey) throw new Error("Enter your Gemini API key first.");
      const resp = await fetch(
        `${cfg.baseUrl}/models?key=${encodeURIComponent(cfg.apiKey)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (!resp.ok) throw new Error(`Gemini models HTTP ${resp.status}`);
      const data = (await resp.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      return (data.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m) => (m.name ?? "").replace(/^models\//, ""))
        .filter(Boolean)
        .sort();
    }

    if (cfg.protocol === "anthropic") {
      if (!cfg.apiKey) throw new Error("Enter your Anthropic API key first.");
      const resp = await fetch(`${cfg.baseUrl}/models`, {
        headers: {
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) throw new Error(`Anthropic models HTTP ${resp.status}`);
      const data = (await resp.json()) as { data?: Array<{ id?: string }> };
      return (data.data ?? []).map((m) => m.id ?? "").filter(Boolean).sort();
    }

    if (cfg.protocol === "cohere") {
      if (!cfg.apiKey) throw new Error("Enter your Cohere API key first.");
      const resp = await fetch(`${cfg.baseUrl.replace(/\/v2$/, "")}/v1/models`, {
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) throw new Error(`Cohere models HTTP ${resp.status}`);
      const data = (await resp.json()) as { models?: Array<{ name?: string }> };
      return (data.models ?? []).map((m) => m.name ?? "").filter(Boolean).sort();
    }

    const headers: Record<string, string> = {};
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const resp = await fetch(`${cfg.baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) throw new Error(`${cfg.label} models HTTP ${resp.status}`);
    const data = (await resp.json()) as { data?: Array<{ id?: string }> };
    return (data.data ?? []).map((m) => m.id ?? "").filter(Boolean).sort();
  }

  private buildCascade(preferredId?: string): string[] {
    const customIds = Array.from(this.registry.values())
      .filter((p) => p.isCustom)
      .map((p) => p.id);
    const candidates = [
      preferredId?.trim(),
      this.config.defaultChatProvider,
      "nvidia_nim",
      "groq",
      "gemini",
      "anthropic",
      ...customIds,
      "workers_ai",
    ].filter((x): x is string => Boolean(x));

    return Array.from(new Set(candidates));
  }

  private buildGeminiParts(msg: ChatMessage): Array<Record<string, unknown>> {
    const parts: Array<Record<string, unknown>> = [];
    for (const att of msg.attachments ?? []) {
      if (att.fileUri) {
        parts.push({ fileData: { fileUri: att.fileUri, mimeType: att.mimeType } });
      } else if (
        att.base64 &&
        (att.kind === "image" || att.kind === "video" || att.kind === "audio" || att.kind === "pdf")
      ) {
        parts.push({ inlineData: { mimeType: att.mimeType, data: att.base64 } });
      } else {
        parts.push({ text: formatAttachmentTextBlock(att) });
      }
    }
    if (msg.content) parts.push({ text: msg.content });
    if (parts.length === 0) parts.push({ text: "(empty)" });
    return parts;
  }

  private buildAnthropicContent(msg: ChatMessage): string | Array<Record<string, unknown>> {
    if (!msg.attachments || msg.attachments.length === 0) return msg.content;
    const blocks: Array<Record<string, unknown>> = [];
    for (const att of msg.attachments) {
      if (att.kind === "image" && att.base64) {
        blocks.push({
          type: "image",
          source: { type: "base64", media_type: att.mimeType, data: att.base64 },
        });
      } else if (att.kind === "pdf" && att.base64) {
        blocks.push({
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: att.base64 },
        });
      } else {
        blocks.push({ type: "text", text: formatAttachmentTextBlock(att) });
      }
    }
    if (msg.content) blocks.push({ type: "text", text: msg.content });
    return blocks;
  }

  private buildOpenAiContent(msg: ChatMessage): string | Array<Record<string, unknown>> {
    if (!msg.attachments || msg.attachments.length === 0) return msg.content;
    const hasImage = msg.attachments.some((a) => a.kind === "image" && a.base64);
    if (!hasImage) {
      const attBlocks = msg.attachments.map(formatAttachmentTextBlock).join("\n\n");
      return `${attBlocks}\n\n${msg.content}`.trim();
    }
    const parts: Array<Record<string, unknown>> = [];
    for (const att of msg.attachments) {
      if (att.kind === "image" && att.base64) {
        parts.push({
          type: "image_url",
          image_url: { url: `data:${att.mimeType};base64,${att.base64}` },
        });
      } else {
        parts.push({ type: "text", text: formatAttachmentTextBlock(att) });
      }
    }
    if (msg.content) parts.push({ type: "text", text: msg.content });
    return parts;
  }

  private flattenPlainContent(msg: ChatMessage): string {
    if (!msg.attachments || msg.attachments.length === 0) return msg.content;
    const blocks = msg.attachments.map(formatAttachmentTextBlock).join("\n\n");
    return `${blocks}\n\n${msg.content}`.trim();
  }

  private async callProvider(
    cfg: RegisteredProvider,
    messages: ChatMessage[],
    options: ChatCompletionOptions
  ): Promise<ChatCompletionResult> {
    const model = options.model?.trim() || cfg.defaultModel;
    const timeoutMs = options.timeoutMs ?? 45000;
    const maxTokens = options.maxTokens ?? 2048;
    const temperature = options.temperature ?? 0.4;

    const thinking = applyOfficialThinkingConfig(
      cfg.protocol,
      cfg.id,
      model,
      options.thinkingLevel,
      maxTokens
    );

    if (cfg.protocol === "anthropic") {
      if (!cfg.apiKey) throw new Error(`${cfg.label} requires an API key.`);
      const sys = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n");
      const conv = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: this.buildAnthropicContent(m) }));

      const body: Record<string, unknown> = {
        model,
        system: sys || undefined,
        messages: conv,
        max_tokens: thinking.anthropicPatch?.maxTokens ?? maxTokens,
      };
      if (!thinking.anthropicPatch?.omitTemperature) {
        body.temperature = temperature;
      }
      if (thinking.anthropicPatch?.thinking) {
        body.thinking = thinking.anthropicPatch.thinking;
      }
      if (thinking.anthropicPatch?.output_config) {
        body.output_config = thinking.anthropicPatch.output_config;
      }
      if (options.webSearch) {
        body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }];
      }

      const resp = await fetch(`${cfg.baseUrl}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) throw new Error(`${cfg.label} HTTP ${resp.status}: ${(await resp.text()).slice(0, 240)}`);

      const data = (await resp.json()) as {
        content?: Array<{
          type?: string;
          text?: string;
          thinking?: string;
          content?: Array<{ url?: string; title?: string }>;
        }>;
      };
      const textParts: string[] = [];
      const thoughtParts: string[] = [];
      const citations: ChatCitation[] = [];
      const seenUrls = new Set<string>();

      for (const block of data.content ?? []) {
        if (block.type === "text" && block.text) textParts.push(block.text);
        if (block.type === "thinking" && block.thinking) thoughtParts.push(block.thinking);
        if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
          for (const item of block.content) {
            if (item.url && !seenUrls.has(item.url)) {
              seenUrls.add(item.url);
              citations.push({
                title: item.title || item.url,
                url: item.url,
                source: "anthropic_web",
              });
            }
          }
        }
      }

      const text = textParts.join("\n").trim();
      if (!text) throw new Error(`${cfg.label} returned empty content.`);
      return {
        text,
        providerId: cfg.id,
        model,
        thinkingUsed: thinking.resolvedLevel,
        reasoningTrace: thoughtParts.join("\n").trim() || undefined,
        citations: citations.length > 0 ? citations : undefined,
        nativeWebSearchUsed: Boolean(options.webSearch),
      };
    }

    if (cfg.protocol === "gemini_native") {
      if (!cfg.apiKey) throw new Error(`${cfg.label} requires an API key.`);
      const sys = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n");
      const contents = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: this.buildGeminiParts(m),
        }));

      const generationConfig: Record<string, unknown> = {
        temperature,
        maxOutputTokens: Math.max(maxTokens, thinking.geminiThinkingConfig ? 4096 : maxTokens),
      };
      if (thinking.geminiThinkingConfig) {
        generationConfig.thinkingConfig = thinking.geminiThinkingConfig;
      }

      const tools: Array<Record<string, unknown>> = [];
      if (options.webSearch) tools.push({ googleSearch: {} });
      if (options.includeUrlContext || options.webSearch) tools.push({ urlContext: {} });

      const payload: Record<string, unknown> = {
        systemInstruction: sys ? { parts: [{ text: sys }] } : undefined,
        contents,
        generationConfig,
      };
      if (tools.length > 0) payload.tools = tools;

      const url = `${cfg.baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(
        cfg.apiKey
      )}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) throw new Error(`${cfg.label} HTTP ${resp.status}: ${(await resp.text()).slice(0, 260)}`);

      const data = (await resp.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          groundingMetadata?: {
            groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
          };
        }>;
      };
      const candidate = data.candidates?.[0];
      const textParts: string[] = [];
      const thoughtParts: string[] = [];
      for (const p of candidate?.content?.parts ?? []) {
        if (!p.text) continue;
        if (p.thought) thoughtParts.push(p.text);
        else textParts.push(p.text);
      }

      const citations: ChatCitation[] = [];
      const seenUrls = new Set<string>();
      for (const ch of candidate?.groundingMetadata?.groundingChunks ?? []) {
        const uri = ch.web?.uri?.trim();
        if (!uri || seenUrls.has(uri)) continue;
        seenUrls.add(uri);
        citations.push({
          title: (ch.web?.title || uri).trim().slice(0, 140),
          url: uri,
          source: "google_search",
        });
      }

      const text = textParts.join("").trim();
      if (!text) throw new Error(`${cfg.label} returned empty content.`);
      return {
        text,
        providerId: cfg.id,
        model,
        thinkingUsed: thinking.resolvedLevel,
        reasoningTrace: thoughtParts.join("\n").trim() || undefined,
        citations: citations.length > 0 ? citations : undefined,
        nativeWebSearchUsed: Boolean(options.webSearch),
      };
    }

    if (cfg.protocol === "cohere") {
      if (!cfg.apiKey) throw new Error(`${cfg.label} requires an API key.`);
      const flatMsgs = messages.map((m) => ({
        role: m.role,
        content: this.flattenPlainContent(m),
      }));
      const resp = await fetch(`${cfg.baseUrl}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: flatMsgs,
          temperature,
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) throw new Error(`${cfg.label} HTTP ${resp.status}: ${(await resp.text()).slice(0, 220)}`);
      const data = (await resp.json()) as {
        message?: { content?: Array<{ text?: string }> };
      };
      const text = (data.message?.content ?? []).map((c) => c.text ?? "").join("").trim();
      if (!text) throw new Error(`${cfg.label} returned empty content.`);
      return { text, providerId: cfg.id, model };
    }

    // Default: OpenAI-compatible `/chat/completions` (OpenAI, NVIDIA NIM, Groq, DeepSeek, Ollama, etc.)
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    const wireMsgs = messages.map((m, idx) => {
      let content = this.buildOpenAiContent(m);
      if (idx === 0 && m.role === "system" && thinking.systemDirective && typeof content === "string") {
        content = `${thinking.systemDirective}\n\n${content}`;
      }
      return { role: m.role, content };
    });

    const body: Record<string, unknown> = {
      model,
      messages: wireMsgs,
      temperature,
      max_tokens: Math.max(maxTokens, thinking.openaiPatch || thinking.systemDirective ? 4096 : maxTokens),
      ...(thinking.openaiPatch ?? {}),
    };

    const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) {
      throw new Error(`${cfg.label} HTTP ${resp.status}: ${(await resp.text()).slice(0, 260)}`);
    }
    const data = (await resp.json()) as {
      choices?: Array<{
        message?: { content?: string; reasoning_content?: string; reasoning?: string };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    const rawContent = msg?.content?.trim() ?? "";
    const split = splitThinkTags(rawContent);
    const trace = [msg?.reasoning_content, msg?.reasoning, split.thought]
      .filter((x): x is string => Boolean(x && x.trim()))
      .join("\n")
      .trim();

    if (!split.text) throw new Error(`${cfg.label} returned an empty completion.`);
    return {
      text: split.text,
      providerId: cfg.id,
      model,
      thinkingUsed: thinking.resolvedLevel,
      reasoningTrace: trace || undefined,
    };
  }

  private async callWorkersAi(
    messages: ChatMessage[],
    options: ChatCompletionOptions
  ): Promise<ChatCompletionResult> {
    if (!this.env.AI) {
      throw new Error("Cloudflare Workers AI binding (env.AI) is not available.");
    }
    const model = options.model?.trim() || this.cfFallbackModel;
    const flatMsgs = messages.map((m) => ({
      role: m.role,
      content: this.flattenPlainContent(m),
    }));
    const res = (await this.env.AI.run(model as keyof AiModels, {
      messages: flatMsgs,
      temperature: options.temperature ?? 0.4,
      max_tokens: options.maxTokens ?? 1536,
    })) as { response?: string; choices?: Array<{ message?: { content?: string } }> };
    const raw = res.response?.trim() || res.choices?.[0]?.message?.content?.trim() || "";
    const split = splitThinkTags(raw);
    if (!split.text) throw new Error("Workers AI returned an empty response.");
    return {
      text: split.text,
      providerId: "workers_ai",
      model,
      reasoningTrace: split.thought,
    };
  }

  /** Generic lightweight SSE line parser (`data: ...` lines). */
  private async readSseJsonLines(
    body: ReadableStream<Uint8Array>,
    onEvent: (parsed: Record<string, unknown>) => void
  ): Promise<void> {
    const reader = body.getReader();
    const dec = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += dec.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          if (parsed && typeof parsed === "object") {
            onEvent(parsed as Record<string, unknown>);
          }
        } catch {
          // Ignore partial/keepalive frames
        }
      }
    }
  }

  private async streamProvider(
    cfg: RegisteredProvider,
    messages: ChatMessage[],
    options: ChatCompletionOptions,
    callbacks: ChatStreamCallbacks
  ): Promise<ChatCompletionResult> {
    const model = options.model?.trim() || cfg.defaultModel;
    const timeoutMs = options.timeoutMs ?? 90000;
    const maxTokens = options.maxTokens ?? 2048;
    const temperature = options.temperature ?? 0.4;
    const thinking = applyOfficialThinkingConfig(
      cfg.protocol,
      cfg.id,
      model,
      options.thinkingLevel,
      maxTokens
    );

    if (cfg.protocol === "gemini_native") {
      if (!cfg.apiKey) throw new Error(`${cfg.label} requires an API key.`);
      const sys = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n");
      const contents = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: this.buildGeminiParts(m),
        }));

      const generationConfig: Record<string, unknown> = {
        temperature,
        maxOutputTokens: Math.max(maxTokens, thinking.geminiThinkingConfig ? 4096 : maxTokens),
      };
      if (thinking.geminiThinkingConfig) {
        generationConfig.thinkingConfig = thinking.geminiThinkingConfig;
      }
      const tools: Array<Record<string, unknown>> = [];
      if (options.webSearch) tools.push({ googleSearch: {} });
      if (options.includeUrlContext || options.webSearch) tools.push({ urlContext: {} });

      const payload: Record<string, unknown> = {
        systemInstruction: sys ? { parts: [{ text: sys }] } : undefined,
        contents,
        generationConfig,
      };
      if (tools.length > 0) payload.tools = tools;

      const url = `${cfg.baseUrl}/models/${encodeURIComponent(
        model
      )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(cfg.apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok || !resp.body) {
        throw new Error(`${cfg.label} HTTP ${resp.status}: ${(await resp.text()).slice(0, 260)}`);
      }

      const textParts: string[] = [];
      const thoughtParts: string[] = [];
      const citations: ChatCitation[] = [];
      const seenUrls = new Set<string>();

      await this.readSseJsonLines(resp.body, (evt) => {
        const cands = evt.candidates as
          | Array<{
              content?: { parts?: Array<{ text?: string; thought?: boolean }> };
              groundingMetadata?: {
                groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
              };
            }>
          | undefined;
        const cand = cands?.[0];
        for (const p of cand?.content?.parts ?? []) {
          if (!p.text) continue;
          if (p.thought) {
            thoughtParts.push(p.text);
            callbacks.onThoughtDelta?.(p.text);
          } else {
            textParts.push(p.text);
            callbacks.onTextDelta?.(p.text);
          }
        }
        for (const ch of cand?.groundingMetadata?.groundingChunks ?? []) {
          const uri = ch.web?.uri?.trim();
          if (!uri || seenUrls.has(uri)) continue;
          seenUrls.add(uri);
          citations.push({
            title: (ch.web?.title || uri).trim().slice(0, 140),
            url: uri,
            source: "google_search",
          });
        }
      });

      const text = textParts.join("").trim();
      if (!text) throw new Error(`${cfg.label} returned empty stream.`);
      return {
        text,
        providerId: cfg.id,
        model,
        thinkingUsed: thinking.resolvedLevel,
        reasoningTrace: thoughtParts.join("").trim() || undefined,
        citations: citations.length > 0 ? citations : undefined,
        nativeWebSearchUsed: Boolean(options.webSearch),
      };
    }

    if (cfg.protocol === "anthropic") {
      if (!cfg.apiKey) throw new Error(`${cfg.label} requires an API key.`);
      const sys = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n");
      const conv = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: this.buildAnthropicContent(m) }));

      const body: Record<string, unknown> = {
        model,
        stream: true,
        system: sys || undefined,
        messages: conv,
        max_tokens: thinking.anthropicPatch?.maxTokens ?? maxTokens,
      };
      if (!thinking.anthropicPatch?.omitTemperature) body.temperature = temperature;
      if (thinking.anthropicPatch?.thinking) body.thinking = thinking.anthropicPatch.thinking;
      if (thinking.anthropicPatch?.output_config) body.output_config = thinking.anthropicPatch.output_config;
      if (options.webSearch) {
        body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }];
      }

      const resp = await fetch(`${cfg.baseUrl}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok || !resp.body) {
        throw new Error(`${cfg.label} HTTP ${resp.status}: ${(await resp.text()).slice(0, 260)}`);
      }

      const textParts: string[] = [];
      const thoughtParts: string[] = [];
      const citations: ChatCitation[] = [];
      const seenUrls = new Set<string>();

      await this.readSseJsonLines(resp.body, (evt) => {
        if (evt.type === "content_block_delta") {
          const delta = evt.delta as { type?: string; text?: string; thinking?: string } | undefined;
          if (delta?.type === "thinking_delta" && delta.thinking) {
            thoughtParts.push(delta.thinking);
            callbacks.onThoughtDelta?.(delta.thinking);
          } else if (delta?.type === "text_delta" && delta.text) {
            textParts.push(delta.text);
            callbacks.onTextDelta?.(delta.text);
          }
        } else if (evt.type === "content_block_start") {
          const cb = evt.content_block as
            | { type?: string; content?: Array<{ url?: string; title?: string }> }
            | undefined;
          if (cb?.type === "web_search_tool_result" && Array.isArray(cb.content)) {
            for (const item of cb.content) {
              if (item.url && !seenUrls.has(item.url)) {
                seenUrls.add(item.url);
                citations.push({ title: item.title || item.url, url: item.url, source: "anthropic_web" });
              }
            }
          }
        }
      });

      const text = textParts.join("").trim();
      if (!text) throw new Error(`${cfg.label} returned empty stream.`);
      return {
        text,
        providerId: cfg.id,
        model,
        thinkingUsed: thinking.resolvedLevel,
        reasoningTrace: thoughtParts.join("").trim() || undefined,
        citations: citations.length > 0 ? citations : undefined,
        nativeWebSearchUsed: Boolean(options.webSearch),
      };
    }

    if (cfg.protocol === "openai") {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      const wireMsgs = messages.map((m, idx) => {
        let content = this.buildOpenAiContent(m);
        if (idx === 0 && m.role === "system" && thinking.systemDirective && typeof content === "string") {
          content = `${thinking.systemDirective}\n\n${content}`;
        }
        return { role: m.role, content };
      });
      const body: Record<string, unknown> = {
        model,
        stream: true,
        messages: wireMsgs,
        temperature,
        max_tokens: Math.max(maxTokens, thinking.openaiPatch || thinking.systemDirective ? 4096 : maxTokens),
        ...(thinking.openaiPatch ?? {}),
      };

      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok || !resp.body) {
        throw new Error(`${cfg.label} HTTP ${resp.status}: ${(await resp.text()).slice(0, 260)}`);
      }

      const rawTextParts: string[] = [];
      const thoughtParts: string[] = [];
      let inInlineThink = false;

      await this.readSseJsonLines(resp.body, (evt) => {
        const choices = evt.choices as
          | Array<{ delta?: { content?: string; reasoning_content?: string; reasoning?: string } }>
          | undefined;
        const delta = choices?.[0]?.delta;
        if (!delta) return;

        const rDelta = delta.reasoning_content ?? delta.reasoning;
        if (rDelta) {
          thoughtParts.push(rDelta);
          callbacks.onThoughtDelta?.(rDelta);
        }

        if (delta.content) {
          rawTextParts.push(delta.content);
          // Handle inline `<think>...</think>` streaming seamlessly
          let chunk = delta.content;
          if (!inInlineThink && chunk.includes("<think>")) {
            const idx = chunk.indexOf("<think>");
            const before = chunk.slice(0, idx);
            if (before) callbacks.onTextDelta?.(before);
            chunk = chunk.slice(idx + 7);
            inInlineThink = true;
          }
          if (inInlineThink) {
            if (chunk.includes("</think>")) {
              const idx = chunk.indexOf("</think>");
              const tPart = chunk.slice(0, idx);
              const after = chunk.slice(idx + 8);
              if (tPart) callbacks.onThoughtDelta?.(tPart);
              inInlineThink = false;
              if (after) callbacks.onTextDelta?.(after);
            } else if (chunk) {
              callbacks.onThoughtDelta?.(chunk);
            }
          } else if (chunk) {
            callbacks.onTextDelta?.(chunk);
          }
        }
      });

      const split = splitThinkTags(rawTextParts.join(""));
      const trace = [thoughtParts.join(""), split.thought]
        .filter((x): x is string => Boolean(x && x.trim()))
        .join("\n")
        .trim();
      if (!split.text) throw new Error(`${cfg.label} returned empty stream.`);
      return {
        text: split.text,
        providerId: cfg.id,
        model,
        thinkingUsed: thinking.resolvedLevel,
        reasoningTrace: trace || undefined,
      };
    }

    // Fallback for Cohere non-SSE
    const res = await this.callProvider(cfg, messages, options);
    if (res.reasoningTrace) callbacks.onThoughtDelta?.(res.reasoningTrace);
    callbacks.onTextDelta?.(res.text);
    return res;
  }

  async streamComplete(
    messages: ChatMessage[],
    options: ChatCompletionOptions = {},
    callbacks: ChatStreamCallbacks = {}
  ): Promise<ChatCompletionResult> {
    const cascade =
      options.strictProvider && options.providerId?.trim()
        ? [options.providerId.trim()]
        : this.buildCascade(options.providerId);
    const errors: string[] = [];

    for (const id of cascade) {
      try {
        if (id === "workers_ai") {
          const res = await this.callWorkersAi(messages, options);
          if (res.reasoningTrace) callbacks.onThoughtDelta?.(res.reasoningTrace);
          callbacks.onTextDelta?.(res.text);
          return res;
        }
        const cfg = this.registry.get(id);
        if (!cfg) {
          if (options.strictProvider) throw new Error(`Provider '${id}' is not registered.`);
          continue;
        }
        const isLocal = cfg.baseUrl.includes("localhost") || cfg.baseUrl.includes("127.0.0.1");
        if (!cfg.apiKey && !isLocal) {
          if (options.strictProvider) throw new Error(`${cfg.label} API key is not configured.`);
          continue;
        }
        const callOpts =
          options.providerId && options.providerId !== id
            ? { ...options, model: undefined, thinkingLevel: undefined }
            : options;
        return await this.streamProvider(cfg, messages, callOpts, callbacks);
      } catch (err) {
        errors.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    throw new Error(
      options.strictProvider
        ? errors[0] || "Selected provider failed."
        : `All configured chat providers failed (${errors.join(" | ") || "no keys or AI binding configured"}).`
    );
  }

  async complete(
    messages: ChatMessage[],
    options: ChatCompletionOptions = {}
  ): Promise<ChatCompletionResult> {
    const cascade =
      options.strictProvider && options.providerId?.trim()
        ? [options.providerId.trim()]
        : this.buildCascade(options.providerId);
    const errors: string[] = [];

    for (const id of cascade) {
      try {
        if (id === "workers_ai") {
          return await this.callWorkersAi(messages, options);
        }
        const cfg = this.registry.get(id);
        if (!cfg) {
          if (options.strictProvider) {
            throw new Error(`Provider '${id}' is not registered.`);
          }
          continue;
        }
        const isLocal = cfg.baseUrl.includes("localhost") || cfg.baseUrl.includes("127.0.0.1");
        if (!cfg.apiKey && !isLocal) {
          if (options.strictProvider) {
            throw new Error(`${cfg.label} API key is not configured.`);
          }
          continue;
        }
        const callOpts =
          options.providerId && options.providerId !== id
            ? { ...options, model: undefined, thinkingLevel: undefined }
            : options;
        return await this.callProvider(cfg, messages, callOpts);
      } catch (err) {
        errors.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    throw new Error(
      options.strictProvider
        ? errors[0] || "Selected provider failed."
        : `All configured chat providers failed (${errors.join(" | ") || "no keys or AI binding configured"}).`
    );
  }
}
