#!/usr/bin/env node
/**
 * ŽYREN AI Companion — Zero-Dependency Stdio-to-HTTPS MCP Bridge
 * Forwards newline-delimited JSON-RPC 2.0 MCP messages over stdio directly to
 * your live Cloudflare Workers `/mcp` endpoint (so every IDE shares real-time D1 memory).
 * Reads `COMPANION_BEARER_TOKEN` from env or sibling `../.dev.vars` (never hardcoded!).
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readDevVar(key) {
  if (process.env[key]?.trim()) return process.env[key].trim();
  const devVarsPath = path.resolve(__dirname, "..", ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    const raw = fs.readFileSync(devVarsPath, "utf-8");
    const m = raw.match(new RegExp(`^${key}\\s*=\\s*(.+)$`, "m"));
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

const MCP_URL = readDevVar("ZYREN_MCP_URL");
const TOKEN = readDevVar("COMPANION_BEARER_TOKEN");

function writeLine(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  // Notifications have no `id` -> forward silently without writing a JSON-RPC response
  const isNotification = msg.id === undefined || msg.id === null;
  if (msg.method === "notifications/initialized" || (isNotification && String(msg.method || "").startsWith("notifications/"))) {
    return;
  }

  if (!TOKEN || !MCP_URL) {
    if (!isNotification) {
      writeLine({
        jsonrpc: "2.0",
        id: msg.id,
        error: {
          code: -32000,
          message: "Missing COMPANION_BEARER_TOKEN or ZYREN_MCP_URL in env or .dev.vars",
        },
      });
    }
    return;
  }

  try {
    const resp = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(msg),
      signal: AbortSignal.timeout(25000),
    });

    if (resp.status === 202 || resp.status === 204) return;
    const text = await resp.text();
    if (!text.trim()) return;

    try {
      const parsed = JSON.parse(text);
      if (!isNotification) writeLine(parsed);
    } catch {
      if (!isNotification) {
        writeLine({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32001, message: `Upstream HTTP ${resp.status}: ${text.slice(0, 200)}` },
        });
      }
    }
  } catch (err) {
    if (!isNotification) {
      writeLine({
        jsonrpc: "2.0",
        id: msg.id,
        error: {
          code: -32002,
          message: `Bridge fetch error: ${err instanceof Error ? err.message : String(err)}`,
        },
      });
    }
  }
});
