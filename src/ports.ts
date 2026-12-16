/**
 * Hexagonal Architecture — Five Explicit Port Interfaces
 * Core domain logic (`src/memory.ts`) depends ONLY on these ports — zero vendor imports!
 */

export type EpistemicClass =
  | "direct_user_claim"
  | "inferred"
  | "hypothetical"
  | "external_quote";

export type PrivacyTier = "assistant_safe" | "private_no_llm";

export type EpisodeChannel = "pwa" | "mcp" | "voice" | "note";

export interface ConversationRecord {
  id: string;
  title: string;
  space: string;
  summaryMd?: string;
  compactedUpToTs?: string | null;
  compactedCount?: number;
  archived?: number;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EpisodeRecord {
  id: string;
  conversationId?: string | null;
  ts: string;
  channel: EpisodeChannel;
  space: string;
  role: "user" | "assistant" | "note";
  content: string;
  privacyTier: PrivacyTier;
  consolidated: number;
  archived?: number;
  archivedAt?: string | null;
  metadataJson?: string | null;
  updatedAt: string;
}

export type ArchiveActor = "user" | "ai" | "mcp";

export interface FactRecord {
  id: string;
  idempotencyKey: string;
  space: string;
  fact: string;
  factNorm: string;
  keywordsBi: string;
  epistemicClass: EpistemicClass;
  confidence: number;
  importance: number;
  privacyTier: PrivacyTier;
  sourceEpisodeId?: string | null;
  evidenceQuote?: string | null;
  validFrom: string;
  validTo?: string | null;
  recordedAt: string;
  supersededBy?: string | null;
  active: number;
  isTop?: number;
  pinnedAt?: string | null;
  archived?: number;
  archivedAt?: string | null;
  archivedBy?: ArchiveActor | null;
  archiveReason?: string | null;
  stateKey?: string | null;
  version: number;
  schemaVersion: number;
  metadataJson?: string | null;
  updatedAt: string;
}

export interface ProfileAnchor {
  key: string;
  markdown: string;
  sourceFactCount: number;
  version: number;
  updatedAt: string;
}

export interface VectorShardRecord {
  shardId: number;
  embedModel: string;
  embedDim: number;
  factIds: string[];
  bqBlob: Uint8Array;
  updatedAt: string;
}

export interface PendingDiffRecord {
  id: string;
  kind: "supersede" | "merge" | "flag_contradiction";
  oldFactId?: string | null;
  proposedFact: string;
  proposedSpace: string;
  proposedKeywords: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  resolvedAt?: string | null;
}

export interface HarnessCheckpointRecord {
  sessionKey: string;
  harness: string;
  workspace: string;
  lastCheckpointAt: string;
  lastTurnCount: number;
  lastDigestHash: string;
  updatedAt: string;
}

export type StyleProfileStatus = "draft" | "active" | "superseded" | "rejected" | "archived";
export type StyleProfileCreator = "auto_sync" | "bootstrap" | "user_edit" | "rollback" | "import";
export type StyleLang = "ar_en" | "en" | "other";
export type StyleExemplarChannel = "pwa" | "voice" | "ide" | "manual_seed";

export interface StyleProfileRecord {
  id: string;
  version: number;
  status: StyleProfileStatus;
  blueprintJson: string;
  manualOverridesMd: string;
  basePrompt: string;
  sourceSampleCount: number;
  createdBy: StyleProfileCreator;
  createdAt: string;
  updatedAt: string;
  archived: number;
  archivedAt?: string | null;
}

export interface StyleExemplarRecord {
  id: string;
  originHash: string;
  lang: StyleLang;
  sourceChannel: StyleExemplarChannel;
  cleanedText: string;
  genericAiContrast: string;
  ideSafe: number;
  lockedByUser: number;
  score: number;
  archived: number;
  archivedAt?: string | null;
  draftProfileId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StyleIntakeRecord {
  id: string;
  contentHash: string;
  harness: string;
  workspace: string;
  lang: StyleLang;
  text: string;
  consumed: number;
  archived: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecallResult {
  fact: FactRecord;
  score: number;
  sources: Array<"fts" | "semantic" | "rerank">;
}

/** Port 1: Storage abstraction (Cloudflare D1 today; swappable to SQLite/Turso/Postgres) */
export interface MemoryStore {
  claimRequest(requestId: string, nowIso: string): Promise<boolean>;

  createConversation(conv: ConversationRecord): Promise<void>;
  listConversations(limit?: number, includeArchived?: boolean): Promise<ConversationRecord[]>;
  listArchivedConversations(limit?: number): Promise<ConversationRecord[]>;
  getConversation(id: string): Promise<ConversationRecord | null>;
  updateConversation(id: string, fields: { title?: string; updatedAt: string }): Promise<void>;
  updateConversationCompaction(
    id: string,
    summaryMd: string,
    compactedUpToTs: string,
    compactedCount: number,
    updatedAt: string
  ): Promise<void>;
  rewindConversationFromEpisode(
    conversationId: string,
    episodeId: string,
    nowIso?: string
  ): Promise<{ archivedCount: number }>;
  archiveConversation(id: string, nowIso: string): Promise<boolean>;
  restoreConversation(id: string, nowIso: string): Promise<boolean>;

  insertEpisode(ep: EpisodeRecord): Promise<void>;
  listRecentEpisodes(limit: number, space?: string, includePrivate?: boolean): Promise<EpisodeRecord[]>;
  listConversationEpisodes(conversationId: string, limit?: number): Promise<EpisodeRecord[]>;
  listUnconsolidatedEpisodes(limit: number): Promise<EpisodeRecord[]>;
  markEpisodesConsolidated(ids: string[], nowIso: string): Promise<void>;
  listEpisodesSince(sinceIso: string, limit: number): Promise<EpisodeRecord[]>;

  insertFact(fact: FactRecord): Promise<{ inserted: boolean }>;
  getFactById(id: string): Promise<FactRecord | null>;
  getActiveFactByStateKey(stateKey: string): Promise<FactRecord | null>;
  listActiveProjectStates(limit?: number): Promise<FactRecord[]>;
  getHarnessCheckpoint(sessionKey: string): Promise<HarnessCheckpointRecord | null>;
  saveHarnessCheckpoint(cp: HarnessCheckpointRecord): Promise<void>;
  listActiveFacts(opts?: {
    space?: string;
    includePrivate?: boolean;
    limit?: number;
  }): Promise<FactRecord[]>;
  listTopRules(opts?: { includePrivate?: boolean; limit?: number }): Promise<FactRecord[]>;
  listArchivedFacts(opts?: {
    query?: string;
    space?: string;
    limit?: number;
  }): Promise<FactRecord[]>;
  countArchivedFacts(): Promise<number>;
  setFactTopStatus(
    factId: string,
    isTop: boolean,
    nowIso: string
  ): Promise<FactRecord | null>;
  archiveFact(
    factId: string,
    opts: { by: ArchiveActor; reason?: string; nowIso: string }
  ): Promise<FactRecord | null>;
  restoreFact(
    factId: string,
    opts: { restoreTop?: boolean; nowIso: string }
  ): Promise<FactRecord | null>;
  listFactsSince(sinceIso: string, limit: number): Promise<FactRecord[]>;
  searchFactsFts(
    query: string,
    opts?: { space?: string; includePrivate?: boolean; limit?: number }
  ): Promise<FactRecord[]>;
  supersedeFact(
    oldFactId: string,
    newFact: FactRecord,
    nowIso: string
  ): Promise<{ superseded: boolean }>;
  deactivateFact(factId: string, nowIso: string): Promise<boolean>;
  listSpaces(): Promise<Array<{ space: string; count: number }>>;

  getProfile(): Promise<ProfileAnchor | null>;
  saveProfile(markdown: string, sourceFactCount: number, nowIso: string): Promise<ProfileAnchor>;

  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string, nowIso: string): Promise<void>;
  getDailyWriteCount(dateYmd: string): Promise<number>;

  listVectorShards(embedModel?: string): Promise<VectorShardRecord[]>;
  upsertVectorShard(shard: VectorShardRecord): Promise<void>;
  clearVectorShards(embedModel?: string): Promise<void>;

  insertPendingDiff(diff: PendingDiffRecord): Promise<void>;
  listPendingDiffs(status?: "pending" | "approved" | "rejected", limit?: number): Promise<PendingDiffRecord[]>;
  resolvePendingDiff(id: string, status: "approved" | "rejected", nowIso: string): Promise<PendingDiffRecord | null>;

  // Adaptive Personal Style Profile (Zero-Delete, Language-Partitioned, Bounded IDE Intake)
  listUserStyleEpisodes(opts: {
    sinceTs?: string;
    order?: "asc" | "desc";
    limit: number;
  }): Promise<EpisodeRecord[]>;
  getActiveStyleProfile(): Promise<StyleProfileRecord | null>;
  getStyleProfileById(id: string): Promise<StyleProfileRecord | null>;
  listStyleProfiles(opts?: {
    status?: StyleProfileStatus;
    limit?: number;
  }): Promise<StyleProfileRecord[]>;
  listStyleProfilesSince(sinceIso: string, limit: number): Promise<StyleProfileRecord[]>;
  getNextStyleProfileVersion(): Promise<number>;
  insertStyleProfile(profile: StyleProfileRecord): Promise<{ version: number }>;
  activateStyleProfile(profileId: string, nowIso: string): Promise<StyleProfileRecord | null>;
  updateStyleProfileStatus(
    profileId: string,
    status: StyleProfileStatus,
    nowIso: string
  ): Promise<StyleProfileRecord | null>;
  upsertStyleExemplar(exemplar: StyleExemplarRecord): Promise<{ inserted: boolean }>;
  upsertStyleExemplarBatch(exemplars: StyleExemplarRecord[]): Promise<{ insertedCount: number }>;
  pruneExcessStyleExemplars(lang: StyleLang, maxActive: number, nowIso: string): Promise<number>;
  listStyleExemplars(opts?: {
    lang?: StyleLang;
    ideSafeOnly?: boolean;
    includeArchived?: boolean;
    limit?: number;
  }): Promise<StyleExemplarRecord[]>;
  listStyleExemplarsSince(sinceIso: string, limit: number): Promise<StyleExemplarRecord[]>;
  updateStyleExemplarFlags(
    exemplarId: string,
    fields: { ideSafe?: boolean; lockedByUser?: boolean; archived?: boolean; cleanedText?: string; genericAiContrast?: string },
    nowIso: string
  ): Promise<StyleExemplarRecord | null>;
  insertStyleIntakeBatch(items: StyleIntakeRecord[]): Promise<{ insertedCount: number }>;
  listPendingStyleIntake(limit: number): Promise<StyleIntakeRecord[]>;
  markStyleIntakeConsumed(ids: string[], nowIso: string): Promise<void>;
}

/** Universal multimodal / document / binary attachment payload */
export interface ChatAttachment {
  name: string;
  mimeType: string;
  size: number;
  kind: "image" | "video" | "audio" | "pdf" | "text" | "office" | "binary";
  /** Base64 payload (no data: prefix) for native multimodal media/PDFs */
  base64?: string;
  /** Gemini Files API URI for large video/audio/PDFs (> 8 MB up to 2 GB) */
  fileUri?: string;
  /** Client-extracted text / Office XML / static PE/ELF DLL inspection summary (0ms Worker CPU!) */
  extractedText?: string;
}

export interface ChatCitation {
  title: string;
  url: string;
  snippet?: string;
  source: string;
}

/** Port 2: Chat LLM abstraction (NVIDIA NIM, Groq ZDR, Gemini Native, Anthropic Native, Cohere, Workers AI) */
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  attachments?: ChatAttachment[];
}

export interface ChatCompletionOptions {
  providerId?: string;
  model?: string;
  thinkingLevel?: string;
  webSearch?: boolean;
  includeUrlContext?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** When true and providerId is set, NEVER cascade silently to other providers or Workers AI. */
  strictProvider?: boolean;
}

export interface ChatCompletionResult {
  text: string;
  providerId: string;
  model: string;
  thinkingUsed?: string;
  reasoningTrace?: string;
  citations?: ChatCitation[];
  nativeWebSearchUsed?: boolean;
}

export type ProviderProtocol = "openai" | "anthropic" | "gemini_native" | "cohere";

export interface CustomProviderSpec {
  id: string;
  label: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  model: string;
  apiKey?: string;
}

export interface ProviderSummary {
  id: string;
  label: string;
  protocol: ProviderProtocol | "workers_ai";
  model: string;
  models: string[];
  available: boolean;
  privacyNote: string;
  isDefault: boolean;
  isCustom?: boolean;
}

export interface ChatStreamCallbacks {
  onThoughtDelta?: (delta: string) => void;
  onTextDelta?: (delta: string) => void;
}

export interface ChatProvider {
  listProviders(): ProviderSummary[];
  complete(
    messages: ChatMessage[],
    options?: ChatCompletionOptions
  ): Promise<ChatCompletionResult>;
  streamComplete?(
    messages: ChatMessage[],
    options?: ChatCompletionOptions,
    callbacks?: ChatStreamCallbacks
  ): Promise<ChatCompletionResult>;
}

/** Port 3: Semantic Embedding + Optional Reranking abstraction (Cloudflare bge-m3 or NVIDIA NIM) */
export interface SemanticEngine {
  readonly engineId: "cloudflare_bge_m3" | "nvidia_nim" | "disabled";
  readonly modelName: string;
  readonly dimensions: number;
  isAvailable(): boolean;
  embed(texts: string[], timeoutMs?: number): Promise<Float32Array[]>;
  rerank?(
    query: string,
    passages: Array<{ id: string; text: string }>,
    topK: number,
    timeoutMs?: number
  ): Promise<Array<{ id: string; score: number }>>;
}

/** Port 4: Sovereign Vault Export abstraction (GitHub Private Repo immutable deltas today) */
export interface VaultSyncResult {
  synced: boolean;
  reason?: string;
  deltaPath?: string;
  factsExported: number;
  episodesExported: number;
  styleProfilesExported?: number;
  styleExemplarsExported?: number;
  profileUpdated: boolean;
  styleProfileUpdated?: boolean;
  syncedAt: string;
}

export interface VaultExporter {
  isConfigured(): boolean;
  syncDelta(store: MemoryStore, nowIso: string): Promise<VaultSyncResult>;
}

/** Port 5: Channel Adapter interface (PWA /api/*, MCP /mcp, or future native/voice channels) */
export interface ChannelAdapter {
  readonly name: string;
  canHandle(request: Request): boolean;
  handle(request: Request, ctx: ExecutionContext): Promise<Response>;
}
