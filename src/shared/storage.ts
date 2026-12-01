import { DEFAULT_SETTINGS } from "./presets.ts";
import type {
  AdScopeSettings,
  AIProviderProfile,
  BoardsState,
  SavedAdRecord,
} from "./types.ts";

const SETTINGS_KEY = "adscope_settings_v1";
const BOARDS_KEY = "adscope_boards_v1";

function hasStorage(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

export async function getSettings(): Promise<AdScopeSettings> {
  if (!hasStorage()) return structuredClone(DEFAULT_SETTINGS);
  const res = await chrome.storage.local.get(SETTINGS_KEY);
  const raw = res[SETTINGS_KEY] as Partial<AdScopeSettings> | undefined;
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    providers: Array.isArray(raw.providers)
      ? raw.providers.slice().sort((a, b) => a.priority - b.priority)
      : [],
  };
}

export async function saveSettings(next: AdScopeSettings): Promise<AdScopeSettings> {
  const normalized: AdScopeSettings = {
    ...DEFAULT_SETTINGS,
    ...next,
    providers: (next.providers ?? []).map((p, idx) => ({ ...p, priority: idx })),
  };
  if (hasStorage()) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: normalized });
  }
  return normalized;
}

export async function updateProviderHealth(
  updates: Map<string, Partial<AIProviderProfile>>,
): Promise<void> {
  if (updates.size === 0) return;
  const st = await getSettings();
  let changed = false;
  const nextProviders = st.providers.map((p) => {
    const patch = updates.get(p.id);
    if (!patch) return p;
    changed = true;
    return { ...p, ...patch };
  });
  if (changed) {
    await saveSettings({ ...st, providers: nextProviders });
  }
}

export async function clearAllCooldowns(): Promise<AdScopeSettings> {
  const st = await getSettings();
  return saveSettings({
    ...st,
    providers: st.providers.map((p) => ({
      ...p,
      cooldownUntil: undefined,
      lastError: undefined,
      lastStatus: undefined,
    })),
  });
}

export async function getBoardsState(): Promise<BoardsState> {
  if (!hasStorage()) return { boards: [], folders: [] };
  const raw = (await chrome.storage.local.get(BOARDS_KEY))[BOARDS_KEY] as
    | Partial<BoardsState>
    | undefined;
  return {
    boards: Array.isArray(raw?.boards) ? raw!.boards : [],
    folders: Array.isArray(raw?.folders) ? raw!.folders : [],
  };
}

export async function saveBoardsState(state: BoardsState): Promise<void> {
  if (hasStorage()) {
    await chrome.storage.local.set({ [BOARDS_KEY]: state });
  }
}

export async function getAllSavedAds(): Promise<SavedAdRecord[]> {
  if (!hasStorage()) return [];
  const all = await chrome.storage.local.get(null);
  return Object.keys(all)
    .filter((k) => k.startsWith("swipe:"))
    .map((k) => all[k] as SavedAdRecord)
    .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

export async function getSavedAd(id: string): Promise<SavedAdRecord | null> {
  if (!hasStorage()) return null;
  const key = "swipe:" + id;
  const raw = (await chrome.storage.local.get(key))[key] as SavedAdRecord | undefined;
  return raw ?? null;
}

export async function putSavedAd(rec: SavedAdRecord): Promise<void> {
  if (hasStorage()) {
    await chrome.storage.local.set({ ["swipe:" + rec.id]: rec });
  }
}

export async function removeSavedAds(ids: string[]): Promise<void> {
  if (!hasStorage() || ids.length === 0) return;
  await chrome.storage.local.remove(ids.map((id) => "swipe:" + id));
}
