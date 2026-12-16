/**
 * ŽYREN AI Companion — Universal OpenCode Native Sync Plugin (`zyren-companion-sync.js`)
 *
 * Auto-loaded by OpenCode from `~/.config/opencode/plugins/zyren-companion-sync.js`:
 * 1. `experimental.chat.system.transform`: Injects Pinned Top Rules + Active Project State + Living Profile
 *    automatically (30-second memory cache for instant style/rule toggles, <3s timeout, 100% fail-open).
 * 2. `event` (`session.idle`): Periodically sends scrubbed incremental session turns to
 *    `POST /api/harness/checkpoint` so milestones & project state stay synced across IDEs & Mobile PWA!
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const CACHE_TTL_MS = 30 * 1000; // 30s TTL so instant style/Top-Rule toggles propagate immediately!
const CHECKPOINT_COOLDOWN_MS = 15 * 60 * 1000;
const MIN_IDLE_EVENTS_BEFORE_SYNC = 4;

function readConfigFromOpenCodeOrEnv() {
  let token = (process.env.COMPANION_BEARER_TOKEN || "").trim();
  let mcpUrl = (process.env.ZYREN_MCP_URL || process.env.ZYREN_COMPANION_URL || "").trim();

  // Fallback 1: read from ~/.config/opencode/opencode.json `mcp.zyren-companion`
  if (!token || !mcpUrl) {
    const ocPath = join(homedir(), ".config", "opencode", "opencode.json");
    if (existsSync(ocPath)) {
      try {
        const cfg = JSON.parse(readFileSync(ocPath, "utf8"));
        const entry = cfg?.mcp?.["zyren-companion"];
        if (entry?.url && !mcpUrl) mcpUrl = String(entry.url).trim();
        const auth = entry?.headers?.Authorization || entry?.headers?.authorization;
        if (typeof auth === "string" && !token) {
          token = auth.replace(/^Bearer\s+/i, "").trim();
        }
      } catch {
        // Ignore parse error
      }
    }
  }

  const baseUrl = mcpUrl.replace(/\/mcp\/?$/i, "").replace(/\/+$/, "");
  return { baseUrl, token };
}

function scrubSecrets(text) {
  return String(text || "")
    .replace(/-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]")
    .replace(/\b(?:sk_live|pk_live|rk_live|sk_test)_[0-9A-Za-z]{16,}\b/g, "[REDACTED_STRIPE_KEY]")
    .replace(/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, "[REDACTED_SLACK_TOKEN]")
    .replace(/\b(AIzaSy[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,}|gho_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|nvapi-[0-9A-Za-z_-]{20,}|sk-(?:proj|ant|live|test|or-v1)-[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z]{32,}|hf_[0-9A-Za-z]{20,}|xai-[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z_-]{20,}|tvly-[0-9A-Za-z_-]{15,})\b/g, "[REDACTED_KEY]")
    .replace(/(Authorization:\s*Bearer\s+)[^\s"'`]+/gi, "$1[REDACTED_TOKEN]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}\b/gi, "$1[REDACTED_TOKEN]")
    .replace(/((?:API_KEY|BEARER_TOKEN|SECRET|PASSWORD|TOKEN)\s*[=:]\s*["']?)[^\s"',;]{10,}/gi, "$1[REDACTED_SECRET]");
}

function isSystemOrSubagentText(text) {
  const t = String(text || "").trim();
  if (!t) return true;
  return (
    /<(?:SYSTEM_MESSAGE|task-notification|agent-notification|subagent[_a-z-]*|system-reminder|tool_result|function_response|zyren_companion_context|user_voice_style)\b/i.test(t) ||
    /^\s*\{\s*"(?:jsonrpc|tool_call_id|tool_use_id)"/i.test(t)
  );
}

export const ZyrenCompanionSyncPlugin = async ({ client, directory }) => {
  const workspaceName = basename(String(directory || process.cwd()).replace(/[\\/]+$/, "")) || "general";
  let cachedContext = "";
  let cachedAt = 0;

  // Track per-session idle count & last checkpoint time in memory
  const sessionTracker = new Map();

  async function getFreshContext() {
    if (cachedContext && Date.now() - cachedAt < CACHE_TTL_MS) {
      return cachedContext;
    }
    const { baseUrl, token } = readConfigFromOpenCodeOrEnv();
    if (!baseUrl || !token) return "";
    try {
      const qs = new URLSearchParams({ harness: "opencode", workspace: workspaceName });
      const resp = await fetch(`${baseUrl}/api/harness/context?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(3000),
      });
      if (!resp.ok) return cachedContext;
      const data = await resp.json();
      if (data?.contextBlock) {
        cachedContext = data.contextBlock;
        cachedAt = Date.now();
      }
      return cachedContext;
    } catch {
      return cachedContext;
    }
  }

  async function maybeSyncSession(sessionId) {
    const { baseUrl, token } = readConfigFromOpenCodeOrEnv();
    if (!baseUrl || !token || !sessionId) return;

    const tracker = sessionTracker.get(sessionId) || { idleCount: 0, lastSentAt: 0 };
    tracker.idleCount += 1;
    const elapsed = Date.now() - tracker.lastSentAt;
    const shouldSync =
      tracker.idleCount >= MIN_IDLE_EVENTS_BEFORE_SYNC ||
      (tracker.idleCount >= 2 && elapsed >= CHECKPOINT_COOLDOWN_MS);

    sessionTracker.set(sessionId, tracker);
    if (!shouldSync) return;

    tracker.idleCount = 0;
    tracker.lastSentAt = Date.now();

    try {
      // Anti-Subagent Firewall: skip OpenCode child/subagent sessions (they have parentID set!)
      if (client?.session?.get) {
        try {
          const meta = await client.session.get({ path: { id: sessionId } });
          const sessionObj = meta?.data || meta;
          if (sessionObj?.parentID) return;
        } catch {
          // Proceed carefully if metadata lookup unavailable
        }
      }

      let messages = [];
      if (client?.session?.messages) {
        const res = await client.session.messages({ path: { id: sessionId } });
        messages = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      }
      const turns = [];
      for (const m of messages.slice(-16)) {
        // Skip synthetic system messages ONLY (NOTE: OpenCode sets `m.info.parentID` on EVERY AssistantMessage!)
        if (m?.info?.synthetic === true) continue;
        const role = m?.info?.role || m?.role;
        if (role !== "user" && role !== "assistant") continue;
        const parts = Array.isArray(m?.parts) ? m.parts : [];
        const text = parts
          .filter(
            (p) =>
              p &&
              p.type === "text" &&
              p.synthetic !== true &&
              typeof p.text === "string"
          )
          .map((p) => p.text)
          .join("\n")
          .trim();
        if (role === "user" && isSystemOrSubagentText(text)) continue;
        if (text.length >= 6) {
          turns.push({ role, text: scrubSecrets(text).slice(0, 1100) });
        }
      }
      if (turns.length === 0) return;

      await fetch(`${baseUrl}/api/harness/checkpoint`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          harness: "opencode",
          sessionId,
          workspace: workspaceName,
          workspaceTitle: workspaceName,
          turns,
        }),
        signal: AbortSignal.timeout(20000),
      });
      // Invalidate cached context so next turn sees updated project state
      cachedAt = 0;
    } catch {
      // Fail-open: never disrupt OpenCode
    }
  }

  return {
    "experimental.chat.system.transform": async (_input, output) => {
      const ctxBlock = await getFreshContext();
      if (ctxBlock && Array.isArray(output?.system)) {
        output.system.push(ctxBlock);
      }
    },
    event: async ({ event }) => {
      if (event?.type === "session.idle") {
        const sessionId =
          event?.properties?.sessionID ||
          event?.data?.sessionID ||
          event?.sessionID ||
          "";
        if (sessionId) {
          // Non-blocking background checkpoint
          void maybeSyncSession(String(sessionId));
        }
      }
    },
  };
};

export default ZyrenCompanionSyncPlugin;
