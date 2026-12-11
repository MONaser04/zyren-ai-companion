/**
 * Feature Flags & Runtime Configuration (Hexagonal Evolvability Layer)
 * Toggle any subsystem cleanly without modifying core memory logic.
 */

export interface FeatureConfig {
  enableSemantic: boolean;
  enableRerank: boolean;
  enableConsolidation: boolean;
  enableGithubSync: boolean;
  enablePwa: boolean;
  enableMcp: boolean;
  defaultChatProvider: string;
  defaultEmbedEngine: "cloudflare_bge_m3" | "nvidia_nim";
  d1DailyWriteCap: number;
  githubRepo: string;
  githubBranch: string;
  customProvider: {
    name: string;
    baseUrl: string;
    model: string;
    apiKey?: string;
  } | null;
}

export interface CompanionEnv {
  DB: D1Database;
  AI?: Ai;
  ASSETS?: Fetcher;
  COMPANION_BEARER_TOKEN?: string;
  GEMINI_API_KEY?: string;
  NVIDIA_API_KEY?: string;
  GROQ_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  TAVILY_API_KEY?: string;
  CUSTOM_PROVIDER_API_KEY?: string;
  CUSTOM_PROVIDERS_JSON?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  ENABLE_SEMANTIC?: string;
  ENABLE_RERANK?: string;
  ENABLE_CONSOLIDATION?: string;
  ENABLE_GITHUB_SYNC?: string;
  ENABLE_PWA?: string;
  ENABLE_MCP?: string;
  DEFAULT_CHAT_PROVIDER?: string;
  DEFAULT_EMBED_ENGINE?: string;
  D1_DAILY_WRITE_CAP?: string;
  CUSTOM_PROVIDER_NAME?: string;
  CUSTOM_PROVIDER_BASE_URL?: string;
  CUSTOM_PROVIDER_MODEL?: string;
}

import type { SyncedUserSettings } from "./crypto_vault";

/** Merge cloud-synced encrypted settings + authenticated per-request headers over Cloudflare env secrets. */
export function mergeRequestKeys(
  env: CompanionEnv,
  request?: Request | null,
  vault?: SyncedUserSettings | null
): CompanionEnv {
  const h = (name: string) => request?.headers.get(name)?.trim() || undefined;
  const vk = vault?.keys;
  const vaultCustomJson =
    vault?.customProviders && vault.customProviders.length > 0
      ? JSON.stringify(vault.customProviders)
      : undefined;

  return {
    ...env,
    GEMINI_API_KEY: h("X-Key-Gemini") ?? vk?.gemini?.trim() ?? env.GEMINI_API_KEY,
    NVIDIA_API_KEY: h("X-Key-Nvidia") ?? vk?.nvidia?.trim() ?? env.NVIDIA_API_KEY,
    GROQ_API_KEY: h("X-Key-Groq") ?? vk?.groq?.trim() ?? env.GROQ_API_KEY,
    ANTHROPIC_API_KEY: h("X-Key-Anthropic") ?? vk?.anthropic?.trim() ?? env.ANTHROPIC_API_KEY,
    TAVILY_API_KEY: h("X-Key-Tavily") ?? vk?.tavily?.trim() ?? env.TAVILY_API_KEY,
    CUSTOM_PROVIDER_API_KEY: h("X-Key-Custom") ?? env.CUSTOM_PROVIDER_API_KEY,
    CUSTOM_PROVIDER_NAME: h("X-Custom-Name") ?? env.CUSTOM_PROVIDER_NAME,
    CUSTOM_PROVIDER_BASE_URL: h("X-Custom-Base-Url") ?? env.CUSTOM_PROVIDER_BASE_URL,
    CUSTOM_PROVIDER_MODEL: h("X-Custom-Model") ?? env.CUSTOM_PROVIDER_MODEL,
    CUSTOM_PROVIDERS_JSON: h("X-Custom-Providers") ?? vaultCustomJson ?? env.CUSTOM_PROVIDERS_JSON,
    GITHUB_TOKEN: h("X-Key-Github") ?? vk?.github?.trim() ?? env.GITHUB_TOKEN,
    GITHUB_REPO: h("X-Github-Repo") ?? vault?.github?.repo?.trim() ?? env.GITHUB_REPO,
    GITHUB_BRANCH: h("X-Github-Branch") ?? vault?.github?.branch?.trim() ?? env.GITHUB_BRANCH,
  };
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  const v = value.trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes") return true;
  if (v === "false" || v === "0" || v === "no") return false;
  return fallback;
}

export function loadConfig(env: CompanionEnv): FeatureConfig {
  const capRaw = Number.parseInt(env.D1_DAILY_WRITE_CAP ?? "60000", 10);
  const embedRaw = (env.DEFAULT_EMBED_ENGINE ?? "cloudflare_bge_m3").trim();
  const customBaseUrl = (env.CUSTOM_PROVIDER_BASE_URL ?? "").trim();
  const customModel = (env.CUSTOM_PROVIDER_MODEL ?? "").trim();

  return {
    enableSemantic: parseBool(env.ENABLE_SEMANTIC, true),
    enableRerank: parseBool(env.ENABLE_RERANK, false),
    enableConsolidation: parseBool(env.ENABLE_CONSOLIDATION, true),
    enableGithubSync: parseBool(env.ENABLE_GITHUB_SYNC, true),
    enablePwa: parseBool(env.ENABLE_PWA, true),
    enableMcp: parseBool(env.ENABLE_MCP, true),
    defaultChatProvider: (env.DEFAULT_CHAT_PROVIDER ?? "nvidia_nim").trim() || "nvidia_nim",
    defaultEmbedEngine: embedRaw === "nvidia_nim" ? "nvidia_nim" : "cloudflare_bge_m3",
    d1DailyWriteCap: Number.isFinite(capRaw) && capRaw > 0 ? capRaw : 60000,
    githubRepo: (env.GITHUB_REPO ?? "").trim(),
    githubBranch: (env.GITHUB_BRANCH ?? "main").trim() || "main",
    customProvider:
      customBaseUrl && customModel
        ? {
            name: (env.CUSTOM_PROVIDER_NAME ?? "custom").trim() || "custom",
            baseUrl: customBaseUrl,
            model: customModel,
            apiKey: env.CUSTOM_PROVIDER_API_KEY?.trim() || undefined,
          }
        : null,
  };
}
