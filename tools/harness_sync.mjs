#!/usr/bin/env node
/**
 * ŽYREN AI Companion — Universal Zero-Dependency Cross-IDE Harness Sync Engine (`tools/harness_sync.mjs`)
 *
 * Works identically across Antigravity, OpenCode, Claude Code, Cursor, Codex, and any future AI harness:
 * - `antigravity-session-start` : Injects <top_rules>, <active_project_state>, and <living_profile> (<3s, fail-open)
 * - `antigravity-stop`          : <25ms non-blocking Stop hook; spawns detached background checkpoint on cooldown/turns
 * - `claude-session-start`      : Claude Code SessionStart hook returning `additionalContext`
 * - `claude-stop`               : Claude Code Stop / PreCompact non-blocking background checkpoint hook
 * - `run-checkpoint`            : Incremental byte-offset JSONL reader + local secret scrubber -> POST /api/harness/checkpoint
 * - `context`                   : Generic CLI context fetcher (`--harness`, `--workspace`)
 *
 * Security & Reliability:
 * - Reads `COMPANION_BEARER_TOKEN` & `ZYREN_MCP_URL` from env or sibling `../.dev.vars` (NEVER hardcoded/printed).
 * - Locally scrubs API keys, Bearer tokens, and private keys BEFORE sending anything over HTTPS.
 * - 100% Fail-Open: never blocks or crashes any IDE if offline or timed out.
 */

import { execFileSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DEV_VARS_PATH = resolve(__dirname, "..", ".dev.vars");
const STATE_DIR = join(homedir(), ".zyren");
const STATE_FILE = join(STATE_DIR, "harness_state.json");

const MIN_TURNS_FOR_SYNC = 4;
const COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes

function readDevVar(key) {
  if (process.env[key] && process.env[key].trim()) return process.env[key].trim();
  if (!existsSync(DEV_VARS_PATH)) return "";
  try {
    const raw = readFileSync(DEV_VARS_PATH, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && m[1] === key) {
        return m[2].replace(/^["']|["']$/g, "").trim();
      }
    }
  } catch {
    return "";
  }
  return "";
}

function getBaseUrl() {
  const explicit = readDevVar("ZYREN_COMPANION_URL");
  if (explicit) return explicit.replace(/\/+$/, "");
  const mcp = readDevVar("ZYREN_MCP_URL");
  if (mcp) return mcp.replace(/\/mcp\/?$/i, "").replace(/\/+$/, "");
  return "";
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

/** Reject subagent relays, MCP payloads, system notifications, and non-human synthetic user events. */
function isSystemOrSubagentText(text) {
  const t = String(text || "").trim();
  if (!t) return true;
  return (
    /<(?:SYSTEM_MESSAGE|task-notification|agent-notification|subagent[_a-z-]*|system-reminder|command-message|local-command-stdout|tool_result|function_response|BROWSER_HOST_FACTS|zyren_companion_context)\b/i.test(t) ||
    /^\[(?:Message|Request interrupted|SYSTEM)\b/i.test(t) ||
    /^\s*\{\s*"(?:jsonrpc|tool_call_id|tool_use_id)"/i.test(t)
  );
}

function loadLocalState() {
  try {
    if (!existsSync(STATE_FILE)) return { sessions: {} };
    const parsed = JSON.parse(readFileSync(STATE_FILE, "utf8"));
    return parsed && typeof parsed === "object" && parsed.sessions ? parsed : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
}

function saveLocalState(state) {
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    // Keep only latest 120 sessions so state file stays tiny (<25 KB)
    const keys = Object.keys(state.sessions || {});
    if (keys.length > 120) {
      keys
        .sort((a, b) => (state.sessions[a]?.updatedAt || 0) - (state.sessions[b]?.updatedAt || 0))
        .slice(0, keys.length - 120)
        .forEach((k) => delete state.sessions[k]);
    }
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Non-fatal
  }
}

async function readStdinJson() {
  if (process.stdin.isTTY) return {};
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function resolveWorkspaceName(payload) {
  const candidates = [];
  if (Array.isArray(payload?.workspacePaths) && payload.workspacePaths.length > 0) {
    candidates.push(payload.workspacePaths[0]);
  }
  if (typeof payload?.cwd === "string" && payload.cwd.trim()) {
    candidates.push(payload.cwd.trim());
  }
  for (const c of candidates) {
    const clean = String(c).replace(/[\\/]+$/, "");
    const leaf = basename(clean);
    if (leaf && leaf.toLowerCase() !== "users" && leaf.toLowerCase() !== "projects") {
      return { path: clean, name: leaf };
    }
  }
  return { path: "", name: "general" };
}

/** Read ONLY bytes appended after `startOffset` (fast even on 15+ MB transcripts!). */
function readTailBytes(filePath, startOffset, maxBytes = 1_500_000) {
  if (!filePath || !existsSync(filePath)) return { text: "", endOffset: startOffset };
  const st = statSync(filePath);
  const fileSize = st.size;
  if (fileSize <= startOffset) return { text: "", endOffset: fileSize };

  let readStart = Math.max(0, startOffset);
  if (fileSize - readStart > maxBytes) {
    readStart = fileSize - maxBytes;
  }
  const len = fileSize - readStart;
  const buf = Buffer.allocUnsafe(len);
  const fd = openSync(filePath, "r");
  try {
    readSync(fd, buf, 0, len, readStart);
  } finally {
    closeSync(fd);
  }
  let text = buf.toString("utf8");
  if (readStart > 0) {
    // Drop partial first line if we jumped into middle of file
    const firstNl = text.indexOf("\n");
    if (firstNl >= 0) text = text.slice(firstNl + 1);
  }
  return { text, endOffset: fileSize };
}

/** Extract clean user/assistant turns from Antigravity or Claude Code JSONL transcripts. */
function parseTranscriptTurns(jsonlText) {
  const turns = [];
  for (const rawLine of jsonlText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.startsWith("{")) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    // Antigravity transcript.jsonl format (extract <USER_REQUEST> BEFORE system-wrapper check!)
    if (obj.type === "USER_INPUT" && typeof obj.content === "string") {
      if (obj.isMeta === true || obj.isSidechain === true) continue;
      const reqMatch = obj.content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
      const cleaned = (
        reqMatch
          ? reqMatch[1]
          : obj.content
              .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, "")
              .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, "")
      ).trim();
      if (cleaned.length >= 4 && !isSystemOrSubagentText(cleaned)) {
        turns.push({ role: "user", text: scrubSecrets(cleaned).slice(0, 1200), ts: obj.created_at });
      }
      continue;
    }
    if (obj.type === "PLANNER_RESPONSE" && typeof obj.response === "string" && obj.response.trim()) {
      const cleaned = obj.response.replace(/<\/?div[^>]*>/gi, "").trim();
      if (cleaned.length >= 10) {
        turns.push({ role: "assistant", text: scrubSecrets(cleaned).slice(0, 1000), ts: obj.created_at });
      }
      continue;
    }

    // Claude Code / Generic JSONL format — STRICT anti-subagent & anti-tool_result firewall!
    if (obj.isMeta === true || obj.isSidechain === true || obj.parentToolUseID) continue;
    const role = obj.role || obj.message?.role;
    const rawContent = obj.content ?? obj.message?.content;
    if ((role === "user" || role === "assistant") && rawContent) {
      let txt = "";
      if (typeof rawContent === "string") {
        txt = rawContent;
      } else if (Array.isArray(rawContent)) {
        // If a Claude Code user message contains ONLY tool_result blocks, skip completely!
        const hasOnlyToolResults = rawContent.every((p) => p && p.type === "tool_result");
        if (hasOnlyToolResults) continue;
        txt = rawContent
          .filter((p) => p && p.type === "text" && typeof p.text === "string")
          .map((p) => p.text)
          .join("\n");
      }
      txt = txt.trim();
      if (role === "user" && isSystemOrSubagentText(txt)) continue;
      if (txt.length >= 6) {
        turns.push({ role, text: scrubSecrets(txt).slice(0, 1100), ts: obj.timestamp || obj.created_at });
      }
    }
  }
  return turns;
}

function getGitSummary(workspacePath) {
  if (!workspacePath || !existsSync(join(workspacePath, ".git"))) return "";
  try {
    const out = execFileSync("git", ["-C", workspacePath, "log", "-n", "5", "--oneline"], {
      encoding: "utf8",
      timeout: 2000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out;
  } catch {
    return "";
  }
}

async function fetchHarnessContext(harness, workspaceName, timeoutMs = 3500) {
  const baseUrl = getBaseUrl();
  const token = readDevVar("COMPANION_BEARER_TOKEN");
  if (!baseUrl || !token) return null;

  const qs = new URLSearchParams({ harness, workspace: workspaceName || "general" });
  const resp = await fetch(`${baseUrl}/api/harness/context?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) return null;
  return resp.json();
}

async function postHarnessCheckpoint(payload, timeoutMs = 30000) {
  const baseUrl = getBaseUrl();
  const token = readDevVar("COMPANION_BEARER_TOKEN");
  if (!baseUrl || !token) return { ok: false, skipped: true, reason: "missing_config" };

  const resp = await fetch(`${baseUrl}/api/harness/checkpoint`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await resp.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, status: resp.status, error: text.slice(0, 200) };
  }
}

function parseCliFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[k] = true;
      } else {
        flags[k] = next;
        i++;
      }
    }
  }
  return flags;
}

async function main() {
  const cmd = process.argv[2] || "";
  const flags = parseCliFlags(process.argv.slice(3));

  try {
    if (cmd === "antigravity-session-start") {
      const input = await readStdinJson();
      const ws = resolveWorkspaceName(input);
      const data = await fetchHarnessContext("antigravity", ws.name, 3500);
      if (data?.contextBlock) {
        process.stdout.write(
          JSON.stringify({
            injectSteps: [
              {
                systemMessage: {
                  systemMessage: data.contextBlock,
                },
              },
            ],
          })
        );
      } else {
        process.stdout.write("{}");
      }
      return;
    }

    if (cmd === "claude-session-start") {
      const input = await readStdinJson();
      const ws = resolveWorkspaceName(input);
      const data = await fetchHarnessContext("claude-code", ws.name, 3500);
      if (data?.contextBlock) {
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: "SessionStart",
              additionalContext: data.contextBlock,
            },
          })
        );
      } else {
        process.stdout.write("{}");
      }
      return;
    }

    if (cmd === "antigravity-stop" || cmd === "claude-stop") {
      const input = await readStdinJson();
      const harness = cmd === "antigravity-stop" ? "antigravity" : "claude-code";
      const sessionId = String(input.conversationId || input.session_id || "").trim();
      const transcriptPath = String(input.transcriptPath || input.transcript_path || "").trim();

      // Never run on subagent sessions, recursive Stop continuation, errors, or missing transcript
      const isSubagentHook =
        input.isSubagent === true ||
        Boolean(input.agent_id) ||
        Boolean(input.parentConversationId) ||
        /[\\/]subagents[\\/]/i.test(transcriptPath);
      if (
        !sessionId ||
        !transcriptPath ||
        !existsSync(transcriptPath) ||
        isSubagentHook ||
        input.continuationActive === true ||
        input.terminationReason === "ERROR"
      ) {
        process.stdout.write("{}");
        return;
      }

      const ws = resolveWorkspaceName(input);
      const localState = loadLocalState();
      const key = `${harness}:${sessionId}`;
      const prev = localState.sessions[key] || { byteOffset: 0, lastSentAt: 0 };

      const { text } = readTailBytes(transcriptPath, prev.byteOffset, 400_000);
      const newTurns = parseTranscriptTurns(text);
      const newUserTurns = newTurns.filter((t) => t.role === "user").length;
      const elapsedMs = Date.now() - (prev.lastSentAt || 0);

      const shouldSync =
        newUserTurns >= MIN_TURNS_FOR_SYNC ||
        (newUserTurns >= 1 && elapsedMs >= COOLDOWN_MS);

      if (shouldSync) {
        // Optimistically bump lastSentAt so concurrent/rapid turns don't double-spawn
        localState.sessions[key] = {
          byteOffset: prev.byteOffset,
          lastSentAt: Date.now(),
          updatedAt: Date.now(),
        };
        saveLocalState(localState);

        // Spawn detached background worker -> returns immediately in <30ms (ZERO IDE lag!)
        const childArgs = [
          __filename,
          "run-checkpoint",
          "--harness",
          harness,
          "--session",
          sessionId,
          "--workspace",
          ws.name,
          "--transcript",
          transcriptPath,
          "--offset",
          String(prev.byteOffset),
        ];
        if (ws.path) childArgs.push("--workspace-path", ws.path);

        const child = spawn(process.execPath, childArgs, {
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        });
        child.unref();
      }

      process.stdout.write("{}");
      return;
    }

    if (cmd === "run-checkpoint") {
      const harness = String(flags.harness || "ide");
      const sessionId = String(flags.session || "manual");
      const workspace = String(flags.workspace || "general");
      const workspacePath = typeof flags["workspace-path"] === "string" ? flags["workspace-path"] : "";
      const transcriptPath = typeof flags.transcript === "string" ? flags.transcript : "";
      const startOffset = Number(flags.offset || 0);
      const force = Boolean(flags.force);

      const { text, endOffset } = readTailBytes(transcriptPath, startOffset, 1_500_000);
      const turns = parseTranscriptTurns(text).slice(-18);
      if (turns.length === 0) {
        if (flags.verbose) console.log(JSON.stringify({ ok: true, skipped: true, reason: "no_turns_parsed" }));
        return;
      }

      const gitSummary = getGitSummary(workspacePath);
      const result = await postHarnessCheckpoint({
        harness,
        sessionId,
        workspace,
        workspaceTitle: workspace,
        turns,
        gitSummary,
        force,
      });

      if (result && result.ok) {
        const localState = loadLocalState();
        const key = `${harness}:${sessionId}`;
        localState.sessions[key] = {
          byteOffset: endOffset,
          lastSentAt: Date.now(),
          updatedAt: Date.now(),
        };
        saveLocalState(localState);
      }
      if (flags.verbose) {
        console.log(JSON.stringify(result, null, 2));
      }
      return;
    }

    if (cmd === "context") {
      const harness = String(flags.harness || "cli");
      const workspace = String(flags.workspace || "general");
      const data = await fetchHarnessContext(harness, workspace, 5000);
      console.log(JSON.stringify(data || { ok: false }, null, 2));
      return;
    }

    console.error("Usage: node tools/harness_sync.mjs <antigravity-session-start|antigravity-stop|claude-session-start|claude-stop|run-checkpoint|context>");
    process.exit(1);
  } catch (err) {
    if (flags.verbose) {
      console.error("harness_sync error:", err instanceof Error ? err.message : String(err));
    }
    // 100% Fail-Open for IDE hooks!
    if (cmd.includes("session-start") || cmd.includes("stop")) {
      process.stdout.write("{}");
    }
  }
}

main();
