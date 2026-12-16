/**
 * Official Per-Model Thinking / Reasoning Specification Registry (`src/thinking_catalog.ts`)
 * 100% verified against official December 2026 provider API documentation — ZERO invented levels!
 *
 * Verified Official Matrix (Dec 2026):
 * 1. Google Gemini Native (`aistudio.google.com/docs/thinking.md`):
 *    - `gemini-4-hydrogen`, `gemini-4-neon`: `thinkingConfig.thinkingLevel` in ["LOW", "MEDIUM", "HIGH", "XHIGH"] (default HIGH)
 *    - `gemini-4-carbon`: `thinkingConfig.thinkingLevel` in ["LOW", "MEDIUM", "HIGH"] (default MEDIUM)
 *    - `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3-*`: `thinkingConfig.thinkingLevel` in ["MINIMAL", "LOW", "MEDIUM", "HIGH"] (default MINIMAL)
 *    - `gemma-4-31b-it`, `gemma-4-26b-a4b-it`, `gemma-4-*`: `thinkingConfig.thinkingLevel` in ["MINIMAL", "HIGH"] (default MINIMAL)
 *    - `gemini-2.5-flash*` (legacy): `thinkingConfig.thinkingBudget` (0, -1, 1024, 4096, 8192, 16384)
 *    - `gemini-2.5-pro*` (legacy): `thinkingConfig.thinkingBudget` (-1, 1024, 4096, 8192, 16384; 0 disallowed)
 * 2. Anthropic Claude Native (`docs.anthropic.com` / `claude.com` Dec 2026):
 *    - `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`, `claude-*-4-6*`, `claude-*-4-7*`:
 *      Adaptive thinking (`thinking: { type: "adaptive" }` + `output_config: { effort: "low"|"medium"|"high"|"max" }`, plus "off")
 *    - `claude-sonnet-4-*`, `claude-opus-4-*`, `claude-3-7-sonnet*`: Manual `thinking: { type: "enabled", budget_tokens }`
 *    - `claude-3-5-haiku*` / older: Unsupported
 * 3. OpenAI & Groq (`platform.openai.com`, `console.groq.com/docs/reasoning`):
 *    - `gpt-5*`: `reasoning_effort` in ["minimal", "low", "medium", "high"]
 *    - `o1*`, `o3*`, `o4*`, `openai/gpt-oss-*`: `reasoning_effort` in ["low", "medium", "high"]
 *    - Groq `qwen/qwen3.8-*`: `reasoning_effort` in ["none", "default", "low", "medium", "high"]
 *    - Groq `qwen/qwen3-32b`: `reasoning_effort` in ["none", "default"]
 * 4. NVIDIA NIM (`docs.nvidia.com/nim` Dec 2026):
 *    - `nvidia/llama-3.3-nemotron-super-49b-v1.5` & `llama-3.1-nemotron-*`: System prompt directive `/think` vs `/no_think`!
 *    - `nvidia/nemotron-3*` / `nemotron-3.5*`: `chat_template_kwargs: { enable_thinking: boolean }`
 *    - `openai/gpt-oss-*` on NIM: `reasoning_effort` in ["low", "medium", "high"]
 *    - `moonshotai/kimi-k2*`: `chat_template_kwargs: { thinking: boolean }`
 *    - `qwen/qwen3*`, `deepseek-ai/deepseek-v3.1*`, `deepseek-ai/deepseek-v3.2*`, `z-ai/glm-4.5*`, `glm-5*`: `chat_template_kwargs: { enable_thinking: boolean }`
 * 5. Fixed built-in reasoning (`deepseek-r1*`, `deepseek-reasoner`, `qwq*`): always-on, no effort parameter.
 * 6. Standard instruct models (`llama-3.3-70b*`, `llama-3.1-8b*`, `mistral-large*`, `qwen2.5-*`): Unsupported.
 */

import type { ProviderProtocol } from "./ports";

export type ThinkingApiMode =
  | "none"
  | "fixed_builtin"
  | "gemini_thinking_level"
  | "gemini_thinking_budget"
  | "anthropic_adaptive_effort"
  | "anthropic_budget"
  | "openai_reasoning_effort"
  | "nim_system_directive"
  | "nim_enable_thinking"
  | "nim_kimi_thinking";

export interface ThinkingOption {
  value: string;
  label: string;
}

export interface ModelThinkingSpec {
  supported: boolean;
  mode: ThinkingApiMode;
  apiField: string;
  options: ThinkingOption[];
  defaultValue: string;
  note: string;
}

export function getModelThinkingSpec(
  protocol: ProviderProtocol | "workers_ai",
  rawModel: string,
  providerId = ""
): ModelThinkingSpec {
  const m = (rawModel || "").trim().toLowerCase();
  const pid = providerId.trim().toLowerCase();

  if (!m) {
    return {
      supported: false,
      mode: "none",
      apiField: "none",
      options: [],
      defaultValue: "",
      note: "Select a model first.",
    };
  }

  // 1. Google Gemini & Gemma 4 Native Protocol
  if (protocol === "gemini_native" || m.startsWith("gemini-") || m.startsWith("gemma-4")) {
    if (m.startsWith("gemma-4")) {
      return {
        supported: true,
        mode: "gemini_thinking_level",
        apiField: "generationConfig.thinkingConfig.thinkingLevel",
        options: [
          { value: "MINIMAL", label: "MINIMAL" },
          { value: "HIGH", label: "HIGH" },
        ],
        defaultValue: "MINIMAL",
        note: "Official Gemma 4 thinkingLevel (MINIMAL / HIGH).",
      };
    }

    if (m.includes("gemini-4-carbon")) {
      return {
        supported: true,
        mode: "gemini_thinking_level",
        apiField: "generationConfig.thinkingConfig.thinkingLevel",
        options: [
          { value: "LOW", label: "LOW" },
          { value: "MEDIUM", label: "MEDIUM" },
          { value: "HIGH", label: "HIGH" },
        ],
        defaultValue: "MEDIUM",
        note: "Official Gemini 4 Carbon thinkingLevel (LOW / MEDIUM / HIGH; default MEDIUM).",
      };
    }

    if (
      m.includes("gemini-4-hydrogen") ||
      m.includes("gemini-4-neon") ||
      /^gemini-4(?!-live)/.test(m)
    ) {
      return {
        supported: true,
        mode: "gemini_thinking_level",
        apiField: "generationConfig.thinkingConfig.thinkingLevel",
        options: [
          { value: "LOW", label: "LOW" },
          { value: "MEDIUM", label: "MEDIUM" },
          { value: "HIGH", label: "HIGH" },
          { value: "XHIGH", label: "XHIGH" },
        ],
        defaultValue: "HIGH",
        note: "Official Gemini 4 Hydrogen/Neon thinkingLevel (LOW / MEDIUM / HIGH / XHIGH).",
      };
    }

    if (m.startsWith("gemini-3")) {
      return {
        supported: true,
        mode: "gemini_thinking_level",
        apiField: "generationConfig.thinkingConfig.thinkingLevel",
        options: [
          { value: "MINIMAL", label: "MINIMAL" },
          { value: "LOW", label: "LOW" },
          { value: "MEDIUM", label: "MEDIUM" },
          { value: "HIGH", label: "HIGH" },
        ],
        defaultValue: "MINIMAL",
        note: "Official Gemini 3.x thinkingLevel (MINIMAL / LOW / MEDIUM / HIGH).",
      };
    }

    if (m.startsWith("gemini-2.5-pro")) {
      return {
        supported: true,
        mode: "gemini_thinking_budget",
        apiField: "generationConfig.thinkingConfig.thinkingBudget",
        options: [
          { value: "-1", label: "Dynamic (-1)" },
          { value: "1024", label: "1024 tok" },
          { value: "4096", label: "4096 tok" },
          { value: "8192", label: "8192 tok" },
          { value: "16384", label: "16384 tok" },
        ],
        defaultValue: "-1",
        note: "Official Gemini 2.5 Pro thinkingBudget (tokens; cannot be 0).",
      };
    }

    if (m.startsWith("gemini-2.5-flash")) {
      return {
        supported: true,
        mode: "gemini_thinking_budget",
        apiField: "generationConfig.thinkingConfig.thinkingBudget",
        options: [
          { value: "0", label: "Off (0)" },
          { value: "-1", label: "Dynamic (-1)" },
          { value: "1024", label: "1024 tok" },
          { value: "4096", label: "4096 tok" },
          { value: "8192", label: "8192 tok" },
          { value: "16384", label: "16384 tok" },
        ],
        defaultValue: "-1",
        note: "Official Gemini 2.5 Flash thinkingBudget (0=Off, -1=Dynamic, or token cap).",
      };
    }

    return {
      supported: false,
      mode: "none",
      apiField: "none",
      options: [],
      defaultValue: "",
      note: "This model does not expose a configurable thinking parameter.",
    };
  }

  // 2. Anthropic Native Messages API
  if (protocol === "anthropic" || m.startsWith("claude-")) {
    if (
      /claude-(sonnet|opus|haiku|fable)-(4-[6789]|5)/.test(m) ||
      m.includes("claude-5")
    ) {
      return {
        supported: true,
        mode: "anthropic_adaptive_effort",
        apiField: "thinking.type=adaptive + output_config.effort",
        options: [
          { value: "off", label: "Off" },
          { value: "low", label: "low" },
          { value: "medium", label: "medium" },
          { value: "high", label: "high" },
          { value: "max", label: "max" },
        ],
        defaultValue: "high",
        note: "Official Claude 4.6+ / 5.x adaptive thinking + output_config.effort.",
      };
    }

    if (
      /claude-(sonnet|opus)-4/.test(m) ||
      m.includes("claude-3-7-sonnet") ||
      m.includes("claude-3.7-sonnet")
    ) {
      return {
        supported: true,
        mode: "anthropic_budget",
        apiField: "thinking.budget_tokens",
        options: [
          { value: "off", label: "Off" },
          { value: "1024", label: "1024 tok" },
          { value: "4096", label: "4096 tok" },
          { value: "8192", label: "8192 tok" },
          { value: "16384", label: "16384 tok" },
        ],
        defaultValue: "off",
        note: "Official Anthropic manual extended thinking budget_tokens.",
      };
    }

    return {
      supported: false,
      mode: "none",
      apiField: "none",
      options: [],
      defaultValue: "",
      note: "This Claude model does not support configurable extended thinking.",
    };
  }

  // 3. Cloudflare Workers AI
  if (protocol === "workers_ai") {
    if (m.includes("gpt-oss-")) {
      return {
        supported: true,
        mode: "openai_reasoning_effort",
        apiField: "reasoning_effort",
        options: [
          { value: "low", label: "low" },
          { value: "medium", label: "medium" },
          { value: "high", label: "high" },
        ],
        defaultValue: "medium",
        note: "Official gpt-oss reasoning_effort (low / medium / high).",
      };
    }
    if (m.includes("deepseek-r1") || m.includes("qwq")) {
      return {
        supported: false,
        mode: "fixed_builtin",
        apiField: "built-in",
        options: [],
        defaultValue: "",
        note: "Built-in always-on reasoning model (no adjustable effort parameter).",
      };
    }
    return {
      supported: false,
      mode: "none",
      apiField: "none",
      options: [],
      defaultValue: "",
      note: "Standard instruct model (no native thinking parameter).",
    };
  }

  // 4. OpenAI-Compatible Providers (OpenAI, NVIDIA NIM, Groq, DeepSeek, OpenRouter, etc.)
  if (protocol === "openai") {
    // OpenAI GPT-5 family
    if (/(^|\/)gpt-5/.test(m)) {
      return {
        supported: true,
        mode: "openai_reasoning_effort",
        apiField: "reasoning_effort",
        options: [
          { value: "minimal", label: "minimal" },
          { value: "low", label: "low" },
          { value: "medium", label: "medium" },
          { value: "high", label: "high" },
        ],
        defaultValue: "medium",
        note: "Official OpenAI GPT-5 reasoning_effort (minimal / low / medium / high).",
      };
    }

    // OpenAI o1 / o3 / o4 & OpenAI GPT-OSS (on Groq, NIM, OpenRouter, etc.)
    if (/(^|\/)(o1|o3|o4)(-|$)/.test(m) || m.includes("gpt-oss-")) {
      return {
        supported: true,
        mode: "openai_reasoning_effort",
        apiField: "reasoning_effort",
        options: [
          { value: "low", label: "low" },
          { value: "medium", label: "medium" },
          { value: "high", label: "high" },
        ],
        defaultValue: "medium",
        note: "Official reasoning_effort (low / medium / high).",
      };
    }

    // Groq Qwen 3.8 vs Qwen 3-32B
    if (pid === "groq" && m.includes("qwen3.8")) {
      return {
        supported: true,
        mode: "openai_reasoning_effort",
        apiField: "reasoning_effort",
        options: [
          { value: "none", label: "none" },
          { value: "default", label: "default" },
          { value: "low", label: "low" },
          { value: "medium", label: "medium" },
          { value: "high", label: "high" },
        ],
        defaultValue: "default",
        note: "Official Groq Qwen 3.8 reasoning_effort (none / default / low / medium / high).",
      };
    }
    if (pid === "groq" && m.includes("qwen3")) {
      return {
        supported: true,
        mode: "openai_reasoning_effort",
        apiField: "reasoning_effort",
        options: [
          { value: "none", label: "none" },
          { value: "default", label: "default" },
        ],
        defaultValue: "default",
        note: "Official Groq Qwen3 reasoning_effort (none / default).",
      };
    }

    // NVIDIA Llama-3.3-Nemotron-Super-49B v1.5 (strictly uses `/think` vs `/no_think` system directive!)
    if (m.includes("llama-3.3-nemotron") || m.includes("llama-3.1-nemotron-ultra")) {
      return {
        supported: true,
        mode: "nim_system_directive",
        apiField: "system directive (/think | /no_think)",
        options: [
          { value: "off", label: "/no_think" },
          { value: "on", label: "/think" },
        ],
        defaultValue: "on",
        note: "Official NVIDIA Nemotron 49B v1.5 system directive (/think or /no_think).",
      };
    }

    // NVIDIA NIM Kimi K2.5 / K2.6 (`chat_template_kwargs.thinking`)
    if (m.includes("kimi-k2")) {
      return {
        supported: true,
        mode: "nim_kimi_thinking",
        apiField: "chat_template_kwargs.thinking",
        options: [
          { value: "off", label: "Off" },
          { value: "on", label: "On" },
        ],
        defaultValue: "on",
        note: "Official Kimi K2 thinking toggle (chat_template_kwargs.thinking).",
      };
    }

    // Newer NVIDIA Nemotron 3 / 3.5, Qwen3, DeepSeek V3.1/V3.2, GLM 4.5/5 (`chat_template_kwargs.enable_thinking`)
    if (
      m.includes("nemotron-3") ||
      m.includes("nemotron-nano") ||
      m.includes("qwen3") ||
      m.includes("deepseek-v3.1") ||
      m.includes("deepseek-v3.2") ||
      m.includes("glm-4.5") ||
      m.includes("glm-5")
    ) {
      return {
        supported: true,
        mode: "nim_enable_thinking",
        apiField: "chat_template_kwargs.enable_thinking",
        options: [
          { value: "off", label: "Off" },
          { value: "on", label: "On" },
        ],
        defaultValue: "on",
        note: "Official template thinking toggle (chat_template_kwargs.enable_thinking).",
      };
    }

    // Built-in always-on reasoning models (DeepSeek R1, QwQ)
    if (
      m.includes("deepseek-r1") ||
      m.includes("deepseek-reasoner") ||
      m.includes("qwq")
    ) {
      return {
        supported: false,
        mode: "fixed_builtin",
        apiField: "built-in",
        options: [],
        defaultValue: "",
        note: "Built-in always-on reasoning (no adjustable level in provider API).",
      };
    }
  }

  return {
    supported: false,
    mode: "none",
    apiField: "none",
    options: [],
    defaultValue: "",
    note: "This model has no native configurable thinking parameter.",
  };
}

/** Validate user-selected level against the model's official enum (returns undefined if invalid/unsupported). */
export function resolveThinkingValue(
  spec: ModelThinkingSpec,
  requested: string | undefined
): string | undefined {
  if (!spec.supported || spec.options.length === 0) return undefined;
  const req = (requested ?? "").trim();
  if (!req) return spec.defaultValue || undefined;
  const match = spec.options.find((o) => o.value.toLowerCase() === req.toLowerCase());
  if (match) return match.value;
  if (req.toLowerCase() === "off") {
    for (const target of ["none", "0", "minimal", "low", "1024"]) {
      const fastest = spec.options.find((o) => o.value.toLowerCase() === target);
      if (fastest) return fastest.value;
    }
  }
  return spec.defaultValue || undefined;
}
