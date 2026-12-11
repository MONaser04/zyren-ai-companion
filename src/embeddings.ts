/**
 * Swappable Semantic Engine Adapter (Port 3)
 * - Default: Cloudflare Workers AI `@cf/baai/bge-m3` (1,075 Neurons/1M -> ~9.3M tokens/day FREE, 100+ langs, ZDR)
 * - Swappable Alternative: NVIDIA NIM NeMo Retriever Embed + Optional Llama-Nemotron-Rerank (`build.nvidia.com` free tier)
 * - Clean Disabled No-Op when `ENABLE_SEMANTIC = false`
 */

import type { CompanionEnv, FeatureConfig } from "./config";
import type { SemanticEngine } from "./ports";

export class DisabledSemanticEngine implements SemanticEngine {
  readonly engineId = "disabled" as const;
  readonly modelName = "disabled";
  readonly dimensions = 0;
  isAvailable(): boolean {
    return false;
  }
  async embed(): Promise<Float32Array[]> {
    return [];
  }
}

export class CloudflareBgeM3Engine implements SemanticEngine {
  readonly engineId = "cloudflare_bge_m3" as const;
  readonly modelName = "@cf/baai/bge-m3";
  readonly dimensions = 1024;

  constructor(private readonly ai: Ai | undefined) {}

  isAvailable(): boolean {
    return Boolean(this.ai);
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    if (!this.ai || texts.length === 0) return [];
    const res = (await this.ai.run("@cf/baai/bge-m3" as keyof AiModels, {
      text: texts,
    })) as { data?: number[][] };

    if (!Array.isArray(res.data)) return [];
    return res.data.map((row) => Float32Array.from(row));
  }
}

export class NvidiaNimSemanticEngine implements SemanticEngine {
  readonly engineId = "nvidia_nim" as const;
  readonly modelName = "nvidia/llama-3.2-nemoretriever-300m-embed-v1";
  readonly rerankModel = "nvidia/llama-3.2-nv-rerankqa-1b-v2";
  readonly dimensions = 2048;

  constructor(private readonly apiKey: string | undefined) {}

  isAvailable(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async embed(texts: string[], timeoutMs = 10000): Promise<Float32Array[]> {
    if (!this.isAvailable() || texts.length === 0) return [];
    const resp = await fetch("https://integrate.api.nvidia.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey!.trim()}`,
      },
      body: JSON.stringify({
        model: this.modelName,
        input: texts,
        input_type: texts.length === 1 ? "query" : "passage",
        encoding_format: "float",
        truncate: "END",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!resp.ok) {
      throw new Error(`NVIDIA NIM embeddings HTTP ${resp.status}`);
    }

    const body = (await resp.json()) as {
      data?: Array<{ embedding?: number[]; index?: number }>;
    };
    const rows = (body.data ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return rows
      .filter((r) => Array.isArray(r.embedding))
      .map((r) => Float32Array.from(r.embedding!));
  }

  async rerank(
    query: string,
    passages: Array<{ id: string; text: string }>,
    topK: number,
    timeoutMs = 8000
  ): Promise<Array<{ id: string; score: number }>> {
    if (!this.isAvailable() || passages.length === 0) return [];
    const resp = await fetch(
      "https://ai.api.nvidia.com/v1/retrieval/nvidia/llama-3_2-nv-rerankqa-1b-v2/reranking",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey!.trim()}`,
        },
        body: JSON.stringify({
          model: this.rerankModel,
          query: { text: query },
          passages: passages.map((p) => ({ text: p.text })),
          truncate: "END",
        }),
        signal: AbortSignal.timeout(timeoutMs),
      }
    );

    if (!resp.ok) {
      throw new Error(`NVIDIA NIM rerank HTTP ${resp.status}`);
    }

    const body = (await resp.json()) as {
      rankings?: Array<{ index: number; logit: number }>;
    };
    return (body.rankings ?? [])
      .filter((r) => r.index >= 0 && r.index < passages.length)
      .sort((a, b) => b.logit - a.logit)
      .slice(0, topK)
      .map((r) => ({ id: passages[r.index].id, score: r.logit }));
  }
}

export function createSemanticEngine(
  env: CompanionEnv,
  config: FeatureConfig,
  overrideEngine?: "cloudflare_bge_m3" | "nvidia_nim" | "disabled"
): SemanticEngine {
  if (!config.enableSemantic || overrideEngine === "disabled") {
    return new DisabledSemanticEngine();
  }
  const selected = overrideEngine ?? config.defaultEmbedEngine;
  if (selected === "nvidia_nim" && env.NVIDIA_API_KEY?.trim()) {
    return new NvidiaNimSemanticEngine(env.NVIDIA_API_KEY);
  }
  if (env.AI) {
    return new CloudflareBgeM3Engine(env.AI);
  }
  if (env.NVIDIA_API_KEY?.trim()) {
    return new NvidiaNimSemanticEngine(env.NVIDIA_API_KEY);
  }
  return new DisabledSemanticEngine();
}
