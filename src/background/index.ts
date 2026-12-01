import { computeDHashFromGray9x8 } from "../shared/insights.ts";
import { MediaVault } from "../shared/media-vault.ts";
import {
  clearAllCooldowns,
  getBoardsState,
  getSavedAd,
  getSettings,
  putSavedAd,
  saveBoardsState,
  saveSettings,
  updateProviderHealth,
} from "../shared/storage.ts";
import type {
  BoardItem,
  NormalizedAd,
  RuntimeMessage,
  SavedAdRecord,
  VideoHookFrame,
} from "../shared/types.ts";
import { callSingleProfile, executeWithFailover } from "./ai/gateway.ts";
import { fetchGoogleAdPreview } from "./google-preview.ts";
import {
  ensureSwipeSheet,
  getGoogleStatus,
  signInGoogle,
  signOutGoogle,
  syncSavedAdToGoogle,
} from "./google-sync.ts";
import { resolveFacebookPage } from "./page-resolver.ts";

let writeQueue = Promise.resolve();
function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function mutateSavedAd(
  id: string,
  fn: (rec: SavedAdRecord) => void,
): Promise<SavedAdRecord | null> {
  return withWriteLock(async () => {
    const rec = await getSavedAd(id);
    if (!rec) return null;
    fn(rec);
    await putSavedAd(rec);
    return rec;
  });
}

async function makePermanentThumb(url: string): Promise<string> {
  if (!url) return "";
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    const w = 360;
    const fullH = Math.round((bmp.height * w) / Math.max(1, bmp.width));
    const h = Math.min(640, Math.max(1, fullH));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, fullH);
    const jpegBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.72 });
    const bytes = new Uint8Array(await jpegBlob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return "data:image/jpeg;base64," + btoa(bin);
  } catch {
    return "";
  }
}

async function cacheAdMediaToVault(rec: SavedAdRecord): Promise<number> {
  let count = 0;
  for (const [i, item] of (rec.media || []).slice(0, 6).entries()) {
    try {
      const res = await fetch(item.url);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.size > 150 * 1024 * 1024) continue;
      await MediaVault.put(rec.id, i, {
        type: item.type,
        mime: blob.type || (item.type === "video" ? "video/mp4" : "image/jpeg"),
        blob,
        size: blob.size,
      });
      count = i + 1;
    } catch {
      // continue
    }
  }
  await mutateSavedAd(rec.id, (x) => {
    x.localMedia = count;
  });
  return count;
}

const hashCache = new Map<string, string>();
async function computeRemoteDHash(url: string): Promise<string> {
  const res = await fetch(url);
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(9, 8);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, 9, 8);
  const rgba = ctx.getImageData(0, 0, 9, 8).data;
  const luma: number[] = [];
  for (let i = 0; i < 72; i++) {
    luma.push(rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114);
  }
  return computeDHashFromGray9x8(luma);
}

async function hashImagesBatch(items: Array<{ id: string; url: string }>) {
  const hashes: Record<string, string> = {};
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const item = items[cursor++];
      if (hashCache.has(item.id)) {
        hashes[item.id] = hashCache.get(item.id)!;
        continue;
      }
      try {
        const h = await computeRemoteDHash(item.url);
        hashCache.set(item.id, h);
        hashes[item.id] = h;
      } catch {
        hashes[item.id] = "";
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { ok: true, hashes };
}

const frameCache = new Map<string, VideoHookFrame[]>();
let offscreenInit: Promise<void> | null = null;
async function ensureOffscreenDoc(): Promise<void> {
  if (await chrome.offscreen.hasDocument?.()) return;
  if (!offscreenInit) {
    offscreenInit = chrome.offscreen
      .createDocument({
        url: "offscreen.html",
        reasons: [chrome.offscreen.Reason.BLOBS],
        justification: "Extract keyframe thumbnails (0s, 1.5s, 3s) from saved video ads.",
      })
      .catch(() => {})
      .finally(() => {
        offscreenInit = null;
      });
  }
  await offscreenInit;
}

async function extractVideoFrames(
  id: string,
  url: string,
  index = 0,
): Promise<{ ok: boolean; frames?: VideoHookFrame[]; error?: string }> {
  if (frameCache.has(id)) return { ok: true, frames: frameCache.get(id) };
  await ensureOffscreenDoc();
  const res = (await chrome.runtime.sendMessage({
    target: "offscreen",
    type: "frames",
    url,
    adId: id,
    index,
  })) as { ok: boolean; frames?: VideoHookFrame[]; error?: string } | undefined;
  if (res?.ok && res.frames) {
    frameCache.set(id, res.frames);
    if (frameCache.size > 300) {
      const firstKey = frameCache.keys().next().value;
      if (firstKey) frameCache.delete(firstKey);
    }
  }
  return res ?? { ok: false };
}

async function addVideoFramesToSavedAd(id: string) {
  const rec = await getSavedAd(id);
  if (!rec) return { ok: false };
  if (rec.frames?.length) return { ok: true, frames: rec.frames };
  const vidIdx = rec.media.findIndex((m) => m.type === "video");
  if (vidIdx < 0) return { ok: false };
  const res = await extractVideoFrames(id, rec.media[vidIdx].url, vidIdx);
  if (res.ok && res.frames?.length) {
    await mutateSavedAd(id, (x) => {
      x.frames = res.frames;
    });
    return { ok: true, frames: res.frames };
  }
  return { ok: false };
}

async function fetchImageAsBase64(url: string): Promise<{
  ok: boolean;
  mimeType?: "image/png" | "image/jpeg" | "image/webp";
  base64Data?: string;
  error?: string;
}> {
  if (!url) return { ok: false, error: "Empty image URL." };
  if (url.startsWith("data:image/")) {
    const m = url.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (m) {
      return {
        ok: true,
        mimeType: m[1] as "image/png" | "image/jpeg" | "image/webp",
        base64Data: m[2],
      };
    }
  }
  const res = await fetch(url);
  if (!res.ok) return { ok: false, error: `HTTP ${res.status} fetching image.` };
  const blob = await res.blob();
  const mime =
    blob.type === "image/png" || blob.type === "image/webp" ? blob.type : "image/jpeg";
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { ok: true, mimeType: mime, base64Data: btoa(bin) };
}

const syncTimers = new Map<string, ReturnType<typeof setTimeout>>();
function scheduleAutoSync(id: string) {
  const prev = syncTimers.get(id);
  if (prev) clearTimeout(prev);
  syncTimers.set(
    id,
    setTimeout(async () => {
      syncTimers.delete(id);
      const [gStatus, st, rec] = await Promise.all([getGoogleStatus(), getSettings(), getSavedAd(id)]);
      if (!gStatus.signedIn || !rec) return;
      if (rec.synced || st.autoSync) {
        await syncSavedAdToGoogle(rec, async (patch) => {
          await mutateSavedAd(id, (x) => Object.assign(x, patch));
        });
      }
    }, 1500),
  );
}

const cleanName = (s: unknown) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 60);
const genId = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function handleBoardOp(msg: Record<string, unknown>) {
  return withWriteLock(async () => {
    const st = await getBoardsState();
    const findBoard = (id: unknown) => st.boards.find((b) => b.id === id);

    switch (msg.op) {
      case "get":
        return { ok: true, state: st };
      case "createBoard": {
        const name = cleanName(msg.name);
        if (!name) return { ok: false, error: "Board name required." };
        const folderId = st.folders.some((f) => f.id === msg.folderId) ? String(msg.folderId) : null;
        let board = st.boards.find(
          (b) => b.name.toLowerCase() === name.toLowerCase() && (b.folderId || null) === folderId,
        );
        if (!board) {
          board = { id: genId("b_"), name, folderId, at: Date.now(), used: Date.now() };
          st.boards.push(board);
          await saveBoardsState(st);
        }
        return { ok: true, board, state: st };
      }
      case "renameBoard": {
        const b = findBoard(msg.id);
        const name = cleanName(msg.name);
        if (!b || !name) return { ok: false };
        b.name = name;
        await saveBoardsState(st);
        return { ok: true, board: b, state: st };
      }
      case "moveBoard": {
        const b = findBoard(msg.id);
        if (!b) return { ok: false };
        b.folderId = st.folders.some((f) => f.id === msg.folderId) ? String(msg.folderId) : null;
        await saveBoardsState(st);
        return { ok: true, state: st };
      }
      case "deleteBoard": {
        if (!findBoard(msg.id)) return { ok: false };
        const boardId = String(msg.id);
        st.boards = st.boards.filter((b) => b.id !== boardId);
        await saveBoardsState(st);
        const all = await chrome.storage.local.get(null);
        for (const k of Object.keys(all).filter((x) => x.startsWith("swipe:"))) {
          const r = all[k] as SavedAdRecord;
          if ((r.boards || []).includes(boardId)) {
            r.boards = r.boards!.filter((x) => x !== boardId);
            await putSavedAd(r);
          }
        }
        return { ok: true, state: st };
      }
      case "createFolder": {
        const name = cleanName(msg.name);
        if (!name) return { ok: false, error: "Folder name required." };
        let folder = st.folders.find((f) => f.name.toLowerCase() === name.toLowerCase());
        if (!folder) {
          folder = { id: genId("f_"), name, at: Date.now() };
          st.folders.push(folder);
          await saveBoardsState(st);
        }
        return { ok: true, folder, state: st };
      }
      case "renameFolder": {
        const f = st.folders.find((x) => x.id === msg.id);
        const name = cleanName(msg.name);
        if (!f || !name) return { ok: false };
        f.name = name;
        await saveBoardsState(st);
        return { ok: true, state: st };
      }
      case "deleteFolder": {
        const fid = String(msg.id);
        st.folders = st.folders.filter((f) => f.id !== fid);
        st.boards.forEach((b: BoardItem) => {
          if (b.folderId === fid) b.folderId = null;
        });
        await saveBoardsState(st);
        return { ok: true, state: st };
      }
      case "adBoards": {
        const add = ((msg.add as string[]) || []).filter((id) => Boolean(findBoard(id)));
        const remove = (msg.remove as string[]) || [];
        add.forEach((id) => {
          const b = findBoard(id);
          if (b) b.used = Date.now();
        });
        if (add.length) await saveBoardsState(st);
        const changed: string[] = [];
        for (const id of (msg.ids as string[]) || []) {
          const rec = await getSavedAd(id);
          if (!rec) continue;
          const prev = JSON.stringify(rec.boards || []);
          rec.boards = [...new Set([...(rec.boards || []).filter((x) => !remove.includes(x)), ...add])];
          if (JSON.stringify(rec.boards) !== prev) {
            await putSavedAd(rec);
            changed.push(id);
            scheduleAutoSync(id);
          }
        }
        return { ok: true, state: st, changed };
      }
      default:
        return { ok: false, error: "Unknown board operation." };
    }
  });
}

async function handleSaveAd(ad: NormalizedAd & { frames?: VideoHookFrame[] }) {
  const thumbData = await makePermanentThumb(ad.thumb);
  let rec: SavedAdRecord = {
    ...ad,
    savedAt: Date.now(),
    tags: [],
    notes: "",
    synced: false,
    driveFiles: [],
    localMedia: 0,
    thumbData,
  };

  await withWriteLock(async () => {
    const existing = await getSavedAd(ad.id);
    if (existing) {
      rec = {
        ...rec,
        tags: existing.tags || [],
        notes: existing.notes || "",
        boards: existing.boards || [],
        savedAt: existing.savedAt || rec.savedAt,
      };
    }
    await putSavedAd(rec);
  });

  // Persist offline media & auto-backup in background
  void (async () => {
    await cacheAdMediaToVault(rec);
    await addVideoFramesToSavedAd(rec.id);
    const [gStatus, st] = await Promise.all([getGoogleStatus(), getSettings()]);
    if (gStatus.signedIn && st.autoSync) {
      const latest = await getSavedAd(rec.id);
      if (latest) {
        await syncSavedAdToGoogle(latest, async (patch) => {
          await mutateSavedAd(rec.id, (x) => Object.assign(x, patch));
        });
      }
    }
  })();

  return { ok: true };
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  const asyncReply = async () => {
    switch (message.type) {
      case "ADSCOPE_OPEN_SWIPE":
        await chrome.tabs.create({ url: chrome.runtime.getURL("swipe.html") });
        return { ok: true };

      case "ADSCOPE_GET_SETTINGS":
        return { ok: true, settings: await getSettings() };

      case "ADSCOPE_SAVE_SETTINGS":
        return { ok: true, settings: await saveSettings(message.settings) };

      case "ADSCOPE_CLEAR_COOLDOWNS":
        return { ok: true, settings: await clearAllCooldowns() };

      case "ADSCOPE_AI_CHAT": {
        const st = await getSettings();
        return executeWithFailover(st, message.request, { onProfileUpdates: updateProviderHealth });
      }

      case "ADSCOPE_AI_TEST_PROFILE":
        return callSingleProfile(message.profile, {
          systemPrompt: "You are a connectivity check helper.",
          userPrompt: 'Reply strictly with: "AdScope OK"',
          maxTokens: 32,
          temperature: 0,
        });

      case "ADSCOPE_FETCH_IMAGE_BASE64":
        return fetchImageAsBase64(message.url);

      case "ADSCOPE_DOWNLOAD":
        for (const item of message.items || []) {
          try {
            await chrome.downloads.download({
              url: item.url,
              filename: item.filename,
              conflictAction: "uniquify",
              saveAs: false,
            });
          } catch {
            // continue remaining files
          }
        }
        return { ok: true };

      case "ADSCOPE_SAVE_AD":
        return handleSaveAd(message.ad);

      case "ADSCOPE_CACHE_MEDIA": {
        const rec = await getSavedAd(message.id);
        const count = rec ? await cacheAdMediaToVault(rec) : 0;
        if (count > 0) await addVideoFramesToSavedAd(message.id);
        return { ok: true, count };
      }

      case "ADSCOPE_SYNC_AD": {
        const rec = await getSavedAd(message.id);
        if (!rec) return { ok: false, error: "Ad not found." };
        return syncSavedAdToGoogle(rec, async (patch) => {
          await mutateSavedAd(message.id, (x) => Object.assign(x, patch));
        });
      }

      case "ADSCOPE_PATCH_AD": {
        const updated = await mutateSavedAd(message.id, (x) => {
          if (message.patch.tags !== undefined) x.tags = message.patch.tags;
          if (message.patch.notes !== undefined) x.notes = message.patch.notes;
        });
        if (!updated) return { ok: false, error: "Ad not found." };
        scheduleAutoSync(message.id);
        return { ok: true, rec: updated };
      }

      case "ADSCOPE_BOARD_OP":
        return handleBoardOp(message as unknown as Record<string, unknown>);

      case "ADSCOPE_HASH_IMAGES":
        return hashImagesBatch(message.items || []);

      case "ADSCOPE_FRAMES":
        return extractVideoFrames(message.id, message.url);

      case "ADSCOPE_RESOLVE_PAGE":
        return resolveFacebookPage(message.slug);

      case "ADSCOPE_BAD_PAGE": {
        const all = await chrome.storage.local.get(null);
        const del = Object.keys(all).filter(
          (k) => /^(fbpage2?:|domainPage:)/.test(k) && (all[k] as { id?: string })?.id === message.id,
        );
        if (del.length) await chrome.storage.local.remove(del);
        return { ok: true };
      }

      case "ADSCOPE_GOOGLE_PREVIEW":
        return fetchGoogleAdPreview(message.url, message.image);

      case "ADSCOPE_G_STATUS":
        return getGoogleStatus();

      case "ADSCOPE_G_SIGN_IN":
        return signInGoogle();

      case "ADSCOPE_G_SIGN_OUT":
        return signOutGoogle();

      case "ADSCOPE_G_ENSURE":
        await ensureSwipeSheet();
        return { ok: true };

      default:
        return { ok: false, error: "Unsupported message type." };
    }
  };

  asyncReply()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true;
});
