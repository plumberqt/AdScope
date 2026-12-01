export type AdSource = "meta" | "google";
export type AdBadge = "winner" | "scaling" | "new" | "killed";
export type CampaignGoal = "sales" | "leads" | "messages" | "traffic" | "app" | "awareness" | "";

export interface AdMediaItem {
  type: "image" | "video";
  url: string;
  thumb?: string;
}

export interface VideoHookFrame {
  t: number;
  src: string;
}

export interface NormalizedAd {
  id: string;
  source: AdSource;
  pageName: string;
  pageId: string;
  pageSlug?: string;
  start: number | null;
  end: number | null;
  active: boolean;
  days: number | null;
  versions: number;
  platforms: string[];
  format: string;
  body: string;
  title: string;
  desc: string;
  cta: string;
  goal: CampaignGoal;
  goalWhy: string;
  link: string;
  landing: string;
  utm: Record<string, string>;
  hook: string;
  offers: string[];
  angles: string[];
  media: AdMediaItem[];
  thumb: string;
  badges: AdBadge[];
  libraryUrl: string;
  advertiserUrl?: string;
  youtube?: string;
  preview?: string;
  image?: string;
  videoId?: string;
  domain?: string;
  enriched?: boolean;
}

export interface SavedAdRecord extends NormalizedAd {
  savedAt: number;
  tags: string[];
  notes: string;
  boards?: string[];
  synced?: boolean;
  driveFiles?: string[];
  shortcuts?: Record<string, string[]>;
  localMedia: number;
  thumbData: string;
  frames?: VideoHookFrame[];
}

export interface BoardItem {
  id: string;
  name: string;
  folderId: string | null;
  at: number;
  used: number;
}

export interface FolderItem {
  id: string;
  name: string;
  at: number;
}

export interface BoardsState {
  boards: BoardItem[];
  folders: FolderItem[];
}

export interface CreativeConcept {
  key: string;
  ads: NormalizedAd[];
  rep: NormalizedAd;
  size: number;
  variants: number;
  active: number;
  maxDays: number;
  formats: string[];
  angles: string[];
  winner: boolean;
  idx: number;
}

export interface VisitSnapshot {
  at: number;
  ids: Record<string, 0 | 1>;
  offers: string[];
  formats: string[];
  count: number;
}

export interface VisitDiffResult {
  first: boolean;
  since?: number;
  newIds?: Set<string>;
  newCount?: number;
  stoppedCount?: number;
  stoppedKnown?: boolean;
  offersAdded?: string[];
  offersRemoved?: string[];
  formatsAdded?: string[];
}

export interface SiteAuditResult {
  host: string;
  brand: string;
  pixels: string[];
  gAds: string[];
  ga4: string[];
  gtm: string[];
  fbEvents: Record<string, number>;
  ga4Events: Record<string, number>;
  gConv: number;
  gRemarketing: number;
  dl: string[];
  sgtm: string;
  tech: Record<string, string[]>;
  theme: string;
  offers: string[];
  codes: string[];
  fb: string[];
  ig: string[];
}

// ---- Multi-Provider BYOK AI + Chat ----

export type ProviderPresetId =
  | "gemini"
  | "openai"
  | "anthropic"
  | "nvidia"
  | "openrouter"
  | "omniroute"
  | "freellmapi"
  | "groq"
  | "ollama"
  | "custom";

export type ProviderProtocol = "gemini" | "anthropic" | "openai-compatible";

export interface AIProviderProfile {
  id: string;
  label: string;
  presetId: ProviderPresetId;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  enabled: boolean;
  priority: number;
  supportsVision: boolean;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
  cooldownUntil?: number;
  lastError?: string;
  lastStatus?: number;
  lastUsedAt?: number;
}

export interface ProviderPreset {
  presetId: ProviderPresetId;
  name: string;
  protocol: ProviderProtocol;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  supportsVision: boolean;
  requiresApiKey: boolean;
  notes: string;
}

export interface AIImageInput {
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  base64Data: string;
}

export interface AIHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AIRequest {
  systemPrompt: string;
  userPrompt: string;
  history?: AIHistoryMessage[];
  images?: AIImageInput[];
  jsonMode?: boolean;
  maxTokens?: number;
  temperature?: number;
}

export interface AIAttemptLog {
  profileId: string;
  label: string;
  model: string;
  ok: boolean;
  status?: number;
  reason?: string;
  durationMs: number;
}

export interface AIResponse {
  ok: boolean;
  text: string;
  json?: unknown;
  usedProfileId?: string;
  usedLabel?: string;
  usedModel?: string;
  attempts: AIAttemptLog[];
  error?: string;
}

export interface GoogleSyncStatus {
  configured: boolean;
  signedIn: boolean;
  email: string;
  sheetUrl: string;
  folderUrl: string;
}

export interface AdScopeSettings {
  autoSync: boolean;
  view: "cards" | "gallery" | "list" | "table";
  sort: "saved" | "days" | "newest" | "brand";
  board: string;
  closed: Record<string, boolean>;
  googleClientId: string;
  aiEnabled: boolean;
  failoverCooldownSeconds: number;
  providers: AIProviderProfile[];
}

export type RuntimeMessage =
  | { type: "ADSCOPE_OPEN_SWIPE" }
  | { type: "ADSCOPE_GET_SETTINGS" }
  | { type: "ADSCOPE_SAVE_SETTINGS"; settings: AdScopeSettings }
  | { type: "ADSCOPE_CLEAR_COOLDOWNS" }
  | { type: "ADSCOPE_AI_CHAT"; request: AIRequest }
  | { type: "ADSCOPE_AI_TEST_PROFILE"; profile: AIProviderProfile }
  | { type: "ADSCOPE_FETCH_IMAGE_BASE64"; url: string }
  | { type: "ADSCOPE_DOWNLOAD"; items: Array<{ url: string; filename: string }> }
  | { type: "ADSCOPE_SAVE_AD"; ad: NormalizedAd & { frames?: VideoHookFrame[] } }
  | { type: "ADSCOPE_CACHE_MEDIA"; id: string }
  | { type: "ADSCOPE_SYNC_AD"; id: string }
  | { type: "ADSCOPE_PATCH_AD"; id: string; patch: { tags?: string[]; notes?: string } }
  | { type: "ADSCOPE_BOARD_OP"; op: string; [key: string]: unknown }
  | { type: "ADSCOPE_HASH_IMAGES"; items: Array<{ id: string; url: string }> }
  | { type: "ADSCOPE_FRAMES"; id: string; url: string }
  | { type: "ADSCOPE_RESOLVE_PAGE"; slug: string }
  | { type: "ADSCOPE_BAD_PAGE"; id: string }
  | { type: "ADSCOPE_GOOGLE_PREVIEW"; url: string; image: string }
  | { type: "ADSCOPE_G_STATUS" }
  | { type: "ADSCOPE_G_SIGN_IN" }
  | { type: "ADSCOPE_G_SIGN_OUT" }
  | { type: "ADSCOPE_G_ENSURE" };
