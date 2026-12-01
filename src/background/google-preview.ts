import { decodeProtoNamedFields, parseGooglePreviewScript } from "../shared/ad-parsers.ts";

const previewCache = new Map<string, Record<string, unknown>>();

async function resolveSimgadImageUrl(id: string): Promise<string> {
  for (const prefix of ["archive/simgad", "simgad"]) {
    const u = `https://tpc.googlesyndication.com/${prefix}/${id}`;
    try {
      const r = await fetch(u, { credentials: "omit" });
      if (r.ok) return u;
    } catch {
      // try next
    }
  }
  return "";
}

async function decodeOverlayParam(url: string): Promise<Record<string, string> | null> {
  let raw: string | null = null;
  try {
    raw = new URL(url).searchParams.get("overlay");
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    let b64 = raw.replace(/^=+/, "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const decompressed = new Uint8Array(await new Response(stream).arrayBuffer());
    const named = decodeProtoNamedFields(decompressed);
    const pick = (...names: string[]) => names.map((n) => named[n]).find(Boolean) ?? "";
    const out = {
      headline: pick("headline", "title", "long_headline"),
      description: pick("description", "body", "text"),
      visurl: pick("visurl", "display_url", "url"),
      cta: pick("call_to_action", "button_label", "cta"),
    };
    return out.headline || out.description ? out : null;
  } catch {
    return null;
  }
}

export async function fetchGoogleAdPreview(url: string, image: string): Promise<Record<string, unknown>> {
  const key = `${url || ""}|${image || ""}`;
  if (previewCache.has(key)) return previewCache.get(key)!;

  const out: Record<string, unknown> = { ok: true };
  try {
    if (url) {
      const ov = await decodeOverlayParam(url);
      if (ov) Object.assign(out, ov);
      if (/content\.js/i.test(url) && (!out.headline || !out.description)) {
        const res = await fetch(url, { credentials: "omit" });
        if (res.ok) {
          const parsed = parseGooglePreviewScript(await res.text());
          for (const [k, v] of Object.entries(parsed)) {
            if (v && !out[k]) out[k] = v;
          }
        }
      }
    }
    if (typeof out.simgad === "string" && !out.image) {
      out.image = await resolveSimgadImageUrl(out.simgad);
    }
    delete out.simgad;

    if (image && /simgad\/(\d+)/.test(image) && !out.image) {
      const ok = await fetch(image, { credentials: "omit" })
        .then((r) => r.ok)
        .catch(() => false);
      if (!ok) {
        out.image = await resolveSimgadImageUrl(image.match(/simgad\/(\d+)/)![1]);
      }
    }
  } catch (err) {
    out.ok = false;
    out.error = err instanceof Error ? err.message : String(err);
  }

  if (previewCache.size > 2500) previewCache.clear();
  previewCache.set(key, out);
  return out;
}
