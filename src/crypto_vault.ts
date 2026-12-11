/**
 * Zero-Trust AES-256-GCM Encrypted Cloud Settings Vault (`src/crypto_vault.ts`)
 * - Derives a 256-bit AES-GCM key via HKDF-SHA256 from `COMPANION_BEARER_TOKEN`
 *   (the master secret NEVER touches D1 or GitHub!)
 * - Uses a fresh random 12-byte IV on every write (`v1:<b64_iv>:<b64_ct>`)
 * - Stored in D1 `meta_state` (NEVER exported to GitHub delta backups!)
 */

import type { CustomProviderSpec } from "./ports";

export const SETTINGS_META_KEY = "encrypted_user_settings_v1";

export interface SyncedUserSettings {
  providerId?: string;
  model?: string;
  chatThinkingLevel?: string;
  webSearchEnabled?: boolean;
  embedEngine?: "cloudflare_bge_m3" | "nvidia_nim" | "disabled";
  transcribeModel?: string;
  liveThinkingLevel?: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
  liveVoice?: string;
  keys?: {
    gemini?: string;
    nvidia?: string;
    groq?: string;
    anthropic?: string;
    tavily?: string;
    github?: string;
  };
  customProviders?: CustomProviderSpec[];
  github?: {
    repo?: string;
    branch?: string;
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(masterSecret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(masterSecret),
    "HKDF",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: enc.encode("zyren-companion-settings-vault-v1"),
      info: enc.encode("aes-256-gcm-key"),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptSettingsVault(
  payload: SyncedUserSettings,
  masterSecret: string
): Promise<string> {
  const key = await deriveAesKey(masterSecret);
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ctBuf))}`;
}

export async function decryptSettingsVault(
  encoded: string | null,
  masterSecret: string | undefined
): Promise<SyncedUserSettings | null> {
  if (!encoded || !masterSecret || !encoded.startsWith("v1:")) return null;
  const parts = encoded.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = await deriveAesKey(masterSecret);
    const iv = base64ToBytes(parts[1]);
    const ct = base64ToBytes(parts[2]);
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    return parsed && typeof parsed === "object" ? (parsed as SyncedUserSettings) : null;
  } catch {
    return null;
  }
}
