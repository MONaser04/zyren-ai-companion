/**
 * Cross-Browser Binary Voice Transcription Adapter
 * - Primary: Groq Whisper (`whisper-large-v3-turbo`) via raw `multipart/form-data` pass-through (zero Base64 CPU!)
 *   Officially supports: mp3, mp4, m4a, webm, ogg, wav, flac up to 25 MB (covers iOS Safari audio/mp4 + Android/Desktop webm/ogg!).
 * - Fallback: Cloudflare Workers AI (`@cf/openai/whisper`) capped strictly at <= 2 MB to stay inside 10ms Worker CPU!
 */

import type { CompanionEnv } from "./config";

const MAX_GROQ_BYTES = 25 * 1024 * 1024; // 25 MB official Groq free cap
const MAX_CF_WHISPER_BYTES = 2 * 1024 * 1024; // 2 MB CPU guard

export interface VoiceTranscriptionResult {
  text: string;
  provider: "groq_whisper" | "workers_ai_whisper";
  mimeType: string;
  sizeBytes: number;
}

function extensionForMime(mime: string, fallbackName: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a")) return "audio.mp4";
  if (lower.includes("webm")) return "audio.webm";
  if (lower.includes("ogg") || lower.includes("opus")) return "audio.ogg";
  if (lower.includes("wav")) return "audio.wav";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "audio.mp3";
  if (lower.includes("flac")) return "audio.flac";
  return fallbackName || "audio.webm";
}

export async function transcribeAudioFile(
  env: CompanionEnv,
  file: File,
  languageHint?: string
): Promise<VoiceTranscriptionResult> {
  const sizeBytes = file.size;
  if (sizeBytes === 0) {
    throw new Error("Uploaded audio file is empty.");
  }
  if (sizeBytes > MAX_GROQ_BYTES) {
    throw new Error("Audio file exceeds the 25 MB limit.");
  }

  const mimeType = file.type || "audio/webm";
  const filename = extensionForMime(mimeType, file.name);
  const groqKey = env.GROQ_API_KEY?.trim();

  // Primary path: Groq Whisper (Zero Base64 CPU; ensure ZDR toggle is ON in Groq Console!)
  if (groqKey) {
    const form = new FormData();
    form.append("file", file, filename);
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");
    if (languageHint && /^[a-z]{2}$/i.test(languageHint)) {
      form.append("language", languageHint.toLowerCase());
    }

    const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
      signal: AbortSignal.timeout(15000),
    });

    if (resp.ok) {
      const data = (await resp.json()) as { text?: string };
      const text = (data.text ?? "").trim();
      if (text) {
        return { text, provider: "groq_whisper", mimeType, sizeBytes };
      }
    } else if (!env.AI) {
      const errText = (await resp.text()).slice(0, 200);
      throw new Error(`Groq Whisper HTTP ${resp.status}: ${errText}`);
    }
  }

  // Fallback path: Cloudflare Workers AI base Whisper (<= 2 MB CPU guard)
  if (env.AI) {
    if (sizeBytes > MAX_CF_WHISPER_BYTES) {
      throw new Error(
        "Groq Whisper unavailable and audio exceeds 2 MB Cloudflare Workers AI fallback cap."
      );
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = (await env.AI.run("@cf/openai/whisper" as keyof AiModels, {
      audio: [...bytes],
    })) as { text?: string };
    const text = (res.text ?? "").trim();
    if (!text) {
      throw new Error("Workers AI Whisper returned an empty transcript.");
    }
    return { text, provider: "workers_ai_whisper", mimeType, sizeBytes };
  }

  throw new Error(
    "No voice provider configured. Set GROQ_API_KEY (recommended, with ZDR ON) or bind Workers AI."
  );
}
