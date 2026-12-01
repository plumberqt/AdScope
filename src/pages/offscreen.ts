import { MediaVault } from "../shared/media-vault.ts";
import type { VideoHookFrame } from "../shared/types.ts";

function waitForEvent(el: HTMLVideoElement, ev: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      el.removeEventListener(ev, onEvent);
      reject(new Error(`Video ${ev} timeout`));
    }, timeoutMs);
    const onEvent = () => {
      clearTimeout(timer);
      el.removeEventListener(ev, onEvent);
      resolve();
    };
    el.addEventListener(ev, onEvent);
    el.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        reject(new Error("Video load error"));
      },
      { once: true },
    );
  });
}

async function grabHookFrames(
  url: string,
  times: number[],
  adId?: string,
  index = 0,
): Promise<VideoHookFrame[]> {
  let blob: Blob | undefined;
  if (adId) {
    try {
      blob = (await MediaVault.get(adId, index))?.blob;
    } catch {
      // fallback to remote fetch
    }
  }
  if (!blob) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Video not reachable");
    blob = await res.blob();
  }

  const blobUrl = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  video.src = blobUrl;

  try {
    await waitForEvent(video, "loadeddata", 15_000);
    const frames: VideoHookFrame[] = [];
    for (const t of times) {
      if (t > video.duration) break;
      video.currentTime = Math.min(t, Math.max(0, video.duration - 0.05));
      await waitForEvent(video, "seeked", 8000);
      const w = 240;
      const h = Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * w) || 300;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")!.drawImage(video, 0, 0, w, h);
      frames.push({ t, src: canvas.toDataURL("image/jpeg", 0.72) });
    }
    return frames;
  } finally {
    URL.revokeObjectURL(blobUrl);
    video.removeAttribute("src");
    video.load();
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen" || msg?.type !== "frames") return false;
  grabHookFrames(msg.url, msg.times || [0.1, 1.5, 3], msg.adId, msg.index || 0)
    .then((frames) => sendResponse({ ok: true, frames }))
    .catch((err) =>
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
    );
  return true;
});
