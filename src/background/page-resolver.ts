export function extractFacebookPageIdFromHtml(html: string): { id: string; name: string } | null {
  if (!html) return null;
  const patterns = [
    /view_all_page_id=(\d{5,})/,
    /"delegate_page_id":"(\d+)"/,
    /"delegate_page":\{[^{}]*?"id":"(\d+)"/,
    /"pageID":"(\d+)"/,
    /fb:\/\/page\/\?id=(\d+)/,
    /fb:\/\/page\/(\d+)/,
    /"page_id":"(\d+)"/,
    /"associated_page_id":"(\d+)"/,
  ];
  let id = "";
  for (const re of patterns) {
    const m = html.match(re);
    if (m) {
      id = m[1];
      break;
    }
  }
  if (!id) return null;

  const nm = html.match(/<meta property="og:title" content="([^"]+)"/) || html.match(/<title>([^<|]+)/);
  let name = nm
    ? nm[1]
        .trim()
        .replace(/&#039;/g, "'")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
    : "";
  if (/^(facebook|log in|log into|login)/i.test(name)) name = "";
  return { id, name };
}

export async function resolveFacebookPage(slugRaw: string): Promise<{
  ok: boolean;
  id?: string;
  name?: string;
}> {
  const slug = String(slugRaw || "")
    .trim()
    .replace(/^https?:\/\/(www\.|m\.|web\.)?(facebook|fb)\.com\//i, "")
    .replace(/[?#].*$/, (m) => (/^\?id=/.test(m) ? m : ""))
    .replace(/\/+$/, "");

  if (!slug) return { ok: false };

  const direct =
    slug.match(/profile\.php\?id=(\d+)/) ||
    slug.match(/^(\d{6,})$/) ||
    slug.match(/-(\d{10,})$/);
  if (direct) return { ok: true, id: direct[1], name: "" };

  const cacheKey = "fbpage2:" + slug.toLowerCase();
  const cached = (await chrome.storage.local.get(cacheKey))[cacheKey] as
    | { id: string; name: string; at: number }
    | undefined;
  if (cached && Date.now() - cached.at < 30 * 86_400_000) {
    return { ok: true, id: cached.id, name: cached.name };
  }

  try {
    const pageSegment = slug.split("/")[0];
    let found: { id: string; name: string } | null = null;
    for (const host of ["www", "m"]) {
      try {
        const res = await fetch(`https://${host}.facebook.com/${encodeURIComponent(pageSegment)}`, {
          credentials: "include",
        });
        if (res.ok) found = extractFacebookPageIdFromHtml(await res.text());
      } catch {
        // try next host
      }
      if (found) break;
    }
    if (!found) return { ok: false };
    await chrome.storage.local.set({ [cacheKey]: { ...found, at: Date.now() } });
    return { ok: true, ...found };
  } catch {
    return { ok: false };
  }
}
