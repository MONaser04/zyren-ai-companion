/**
 * Sovereign Vault Exporter (Port 4 — GitHub Private Repo Immutable Deltas)
 * - ZERO read-modify-write on growing files (immune to GitHub 1 MB Base64 ceiling & 10ms Cron CPU!)
 * - Writes small immutable `deltas/YYYY/YYYY-MM/YYYY-MM-DD_HHMMSS.jsonl` files via pure PUT
 * - Updates compact `PROFILE_ANCHOR.md` (<4 KB) only when changed
 */

import type { CompanionEnv, FeatureConfig } from "./config";
import type { MemoryStore, VaultExporter, VaultSyncResult } from "./ports";
import { getStyleConfig, renderStyleProfileMarkdown } from "./style";

/** Chunk-safe UTF-8 -> Base64 encoder (never overflows call stack on large strings). */
export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function buildDeltaPath(nowIso: string): string {
  // e.g. 2026-12-10T23:51:19.123Z -> deltas/2026/2026-12/2026-12-10_235119.jsonl
  const yyyy = nowIso.slice(0, 4);
  const ym = nowIso.slice(0, 7);
  const ymd = nowIso.slice(0, 10);
  const hms = nowIso.slice(11, 19).replace(/:/g, "");
  return `deltas/${yyyy}/${ym}/${ymd}_${hms}.jsonl`;
}

export class GitHubVaultExporter implements VaultExporter {
  private readonly token: string;
  private readonly repo: string;
  private readonly branch: string;

  constructor(env: CompanionEnv, config: FeatureConfig) {
    this.token = (env.GITHUB_TOKEN ?? "").trim();
    this.repo = config.githubRepo;
    this.branch = config.githubBranch;
  }

  isConfigured(): boolean {
    return Boolean(this.token && this.repo && this.repo.includes("/"));
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "zyren-ai-companion-v1",
      "Content-Type": "application/json",
    };
  }

  private async putFile(
    path: string,
    content: string,
    message: string,
    existingSha?: string
  ): Promise<void> {
    const url = `https://api.github.com/repos/${this.repo}/contents/${path}`;
    const payload: Record<string, unknown> = {
      message,
      content: utf8ToBase64(content),
      branch: this.branch,
    };
    if (existingSha) payload.sha = existingSha;

    const resp = await fetch(url, {
      method: "PUT",
      headers: this.headers(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) {
      const txt = (await resp.text()).slice(0, 220);
      throw new Error(`GitHub PUT ${path} failed (${resp.status}): ${txt}`);
    }
  }

  private async getFileSha(path: string): Promise<string | undefined> {
    const url = `https://api.github.com/repos/${this.repo}/contents/${path}?ref=${encodeURIComponent(
      this.branch
    )}`;
    const resp = await fetch(url, {
      method: "GET",
      headers: this.headers(),
      signal: AbortSignal.timeout(8000),
    });
    if (resp.status === 404) return undefined;
    if (!resp.ok) {
      throw new Error(`GitHub GET ${path} failed (${resp.status})`);
    }
    const data = (await resp.json()) as { sha?: string };
    return data.sha;
  }

  async syncDelta(store: MemoryStore, nowIso: string): Promise<VaultSyncResult> {
    if (!this.isConfigured()) {
      return {
        synced: false,
        reason: "GITHUB_TOKEN or GITHUB_REPO not configured.",
        factsExported: 0,
        episodesExported: 0,
        profileUpdated: false,
        syncedAt: nowIso,
      };
    }

    const lastSync = (await store.getMeta("last_github_sync_ts")) ?? "1970-01-01T00:00:00.000Z";
    const [facts, episodes, profile, styleProfiles, styleExemplars, activeStyle, styleCfg] =
      await Promise.all([
        store.listFactsSince(lastSync, 250),
        store.listEpisodesSince(lastSync, 250),
        store.getProfile(),
        store.listStyleProfilesSince(lastSync, 50),
        store.listStyleExemplarsSince(lastSync, 100),
        store.getActiveStyleProfile(),
        getStyleConfig(store),
      ]);

    const profileChanged = Boolean(profile && profile.updatedAt > lastSync);
    const styleConfigChanged = Boolean(styleCfg.versionUpdatedAt && styleCfg.versionUpdatedAt > lastSync);
    const styleChanged = styleProfiles.length > 0 || styleExemplars.length > 0 || styleConfigChanged;

    if (facts.length === 0 && episodes.length === 0 && !profileChanged && !styleChanged) {
      return {
        synced: false,
        reason: "No new memories since last sync (0-cost no-op).",
        factsExported: 0,
        episodesExported: 0,
        styleProfilesExported: 0,
        styleExemplarsExported: 0,
        profileUpdated: false,
        styleProfileUpdated: false,
        syncedAt: nowIso,
      };
    }

    let deltaPath: string | undefined;
    if (
      facts.length > 0 ||
      episodes.length > 0 ||
      styleProfiles.length > 0 ||
      styleExemplars.length > 0 ||
      styleConfigChanged
    ) {
      const lines: string[] = [];
      for (const ep of episodes) {
        lines.push(JSON.stringify({ record_type: "episode", schema_version: 1, data: ep }));
      }
      for (const f of facts) {
        lines.push(JSON.stringify({ record_type: "fact", schema_version: f.schemaVersion, data: f }));
      }
      for (const sp of styleProfiles) {
        lines.push(JSON.stringify({ record_type: "style_profile", schema_version: 1, data: sp }));
      }
      // NOTE: Only scrubbed `cleanedText` + `genericAiContrast` are exported; raw voice excerpts & `style_intake` are NEVER exported!
      for (const se of styleExemplars) {
        lines.push(JSON.stringify({ record_type: "style_exemplar", schema_version: 1, data: se }));
      }
      if (styleConfigChanged) {
        lines.push(JSON.stringify({ record_type: "style_config", schema_version: 1, data: styleCfg }));
      }
      deltaPath = buildDeltaPath(nowIso);
      await this.putFile(
        deltaPath,
        lines.join("\n") + "\n",
        `chore(vault): sync delta (${facts.length} facts, ${episodes.length} episodes, ${styleProfiles.length} style profiles)`
      );
    }

    let profileUpdated = false;
    if (profileChanged && profile) {
      const sha = await this.getFileSha("PROFILE_ANCHOR.md");
      await this.putFile(
        "PROFILE_ANCHOR.md",
        profile.markdown + "\n",
        `chore(vault): update PROFILE_ANCHOR.md (v${profile.version})`,
        sha
      );
      profileUpdated = true;
    }

    let styleProfileUpdated = false;
    if (styleChanged && activeStyle) {
      const activeExemplars = await store.listStyleExemplars({ limit: 24 });
      const styleMd = renderStyleProfileMarkdown(activeStyle, activeExemplars, styleCfg);
      const sha = await this.getFileSha("STYLE_PROFILE.md");
      await this.putFile(
        "STYLE_PROFILE.md",
        styleMd,
        `chore(vault): update STYLE_PROFILE.md (v${activeStyle.version})`,
        sha
      );
      styleProfileUpdated = true;
    }

    if (!deltaPath && !profileUpdated && !styleProfileUpdated) {
      return {
        synced: false,
        reason: "No exportable files changed since last sync.",
        factsExported: 0,
        episodesExported: 0,
        styleProfilesExported: 0,
        styleExemplarsExported: 0,
        profileUpdated: false,
        styleProfileUpdated: false,
        syncedAt: nowIso,
      };
    }

    // Advance watermarks only after GitHub commits succeed
    const maxTs = [
      ...facts.map((f) => f.updatedAt),
      ...episodes.map((e) => e.updatedAt),
      ...styleProfiles.map((sp) => sp.updatedAt),
      ...styleExemplars.map((se) => se.updatedAt),
      profile?.updatedAt ?? "",
      styleCfg.versionUpdatedAt ?? "",
      nowIso,
    ]
      .filter(Boolean)
      .sort()
      .pop()!;

    await store.setMeta("last_github_sync_ts", maxTs, nowIso);
    await store.setMeta("last_backup_at", nowIso, nowIso);

    return {
      synced: true,
      deltaPath,
      factsExported: facts.length,
      episodesExported: episodes.length,
      styleProfilesExported: styleProfiles.length,
      styleExemplarsExported: styleExemplars.length,
      profileUpdated,
      styleProfileUpdated,
      syncedAt: nowIso,
    };
  }
}
