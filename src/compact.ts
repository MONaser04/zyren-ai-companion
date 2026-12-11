/**
 * Conversation Auto-Compacting Engine (`src/compact.ts`)
 * Prevents context rot in long conversations while preserving 100% of raw episodes in D1 for UI history.
 * - Triggers automatically when uncompacted turns > 12 OR uncompacted chars > 14,000 (or manually on demand)
 * - Keeps the latest 6 turns verbatim and merges earlier turns into a crisp structured rolling summary
 */

import type { ChatProvider, ConversationRecord, EpisodeRecord, MemoryStore } from "./ports";

export const AUTO_COMPACT_MAX_TURNS = 12;
export const AUTO_COMPACT_MAX_CHARS = 14_000;
export const AUTO_COMPACT_KEEP_RECENT = 6;

export interface CompactionOutcome {
  compacted: boolean;
  summaryMd: string;
  compactedUpToTs: string | null;
  compactedCount: number;
  newlySummarized: number;
}

/** Determine whether a conversation's uncompacted history should be auto-compacted. */
export function shouldAutoCompact(
  uncompactedEpisodes: EpisodeRecord[],
  force = false
): boolean {
  if (force) return uncompactedEpisodes.length > AUTO_COMPACT_KEEP_RECENT;
  if (uncompactedEpisodes.length > AUTO_COMPACT_MAX_TURNS) return true;
  const totalChars = uncompactedEpisodes.reduce((acc, e) => acc + e.content.length, 0);
  return totalChars > AUTO_COMPACT_MAX_CHARS && uncompactedEpisodes.length > AUTO_COMPACT_KEEP_RECENT;
}

/** Deterministic zero-LLM fallback summary if provider call fails during compaction. */
function buildDeterministicFallbackSummary(
  prevSummary: string,
  olderEpisodes: EpisodeRecord[]
): string {
  const bullets = olderEpisodes
    .slice(-16)
    .map((e) => `- [${e.role}] ${e.content.replace(/\s+/g, " ").trim().slice(0, 180)}`);
  return [prevSummary.trim(), ...bullets].filter(Boolean).join("\n").slice(0, 3200);
}

/**
 * Compact older turns in a conversation into a rolling structured summary stored on `conversations`.
 * Never deletes raw episodes (full chat history stays intact in UI & GitHub backups!).
 */
export async function maybeCompactConversation(
  store: MemoryStore,
  chatProvider: ChatProvider,
  conversation: ConversationRecord,
  allEpisodes: EpisodeRecord[],
  opts: { providerId?: string; model?: string; force?: boolean; nowIso?: string } = {}
): Promise<CompactionOutcome> {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const prevSummary = (conversation.summaryMd ?? "").trim();
  const prevCutoff = conversation.compactedUpToTs ?? null;
  const prevCount = conversation.compactedCount ?? 0;

  const eligible = allEpisodes.filter(
    (e) =>
      e.privacyTier !== "private_no_llm" &&
      (e.role === "user" || e.role === "assistant") &&
      (!prevCutoff || e.ts > prevCutoff)
  );

  if (!shouldAutoCompact(eligible, Boolean(opts.force))) {
    return {
      compacted: false,
      summaryMd: prevSummary,
      compactedUpToTs: prevCutoff,
      compactedCount: prevCount,
      newlySummarized: 0,
    };
  }

  const toSummarize = eligible.slice(0, Math.max(0, eligible.length - AUTO_COMPACT_KEEP_RECENT));
  if (toSummarize.length === 0) {
    return {
      compacted: false,
      summaryMd: prevSummary,
      compactedUpToTs: prevCutoff,
      compactedCount: prevCount,
      newlySummarized: 0,
    };
  }

  const transcript = toSummarize
    .map((e) => `${e.role === "user" ? "User" : "Assistant"}: ${e.content.slice(0, 900)}`)
    .join("\n")
    .slice(0, 12_000);

  let nextSummary = "";
  try {
    const res = await chatProvider.complete(
      [
        {
          role: "system",
          content:
            "Compress the earlier conversation turns into a crisp, high-signal rolling summary in clean Markdown (<= 350 words). Preserve key goals, decisions, constraints, code/file names, numbers, and open questions. Output ONLY the summary Markdown.",
        },
        {
          role: "user",
          content: [
            prevSummary ? `PREVIOUS SUMMARY:\n${prevSummary}\n` : "",
            `NEW TURNS TO FOLD IN (${toSummarize.length}):\n${transcript}`,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
      {
        providerId: opts.providerId,
        model: opts.model,
        temperature: 0.1,
        maxTokens: 600,
        timeoutMs: 12000,
      }
    );
    nextSummary = res.text.trim().slice(0, 3600);
  } catch {
    nextSummary = buildDeterministicFallbackSummary(prevSummary, toSummarize);
  }

  const newCutoff = toSummarize[toSummarize.length - 1].ts;
  const newCount = prevCount + toSummarize.length;

  await store.updateConversationCompaction(
    conversation.id,
    nextSummary,
    newCutoff,
    newCount,
    nowIso
  );

  return {
    compacted: true,
    summaryMd: nextSummary,
    compactedUpToTs: newCutoff,
    compactedCount: newCount,
    newlySummarized: toSummarize.length,
  };
}
