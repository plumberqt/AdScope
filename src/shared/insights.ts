import type { CreativeConcept, NormalizedAd, VisitDiffResult, VisitSnapshot } from "./types.ts";

function popcount32(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function hammingDistanceHex(a: string, b: string): number {
  if (!a || !b || a.length !== 16 || b.length !== 16) return 64;
  const hi = (parseInt(a.slice(0, 8), 16) ^ parseInt(b.slice(0, 8), 16)) >>> 0;
  const lo = (parseInt(a.slice(8), 16) ^ parseInt(b.slice(8), 16)) >>> 0;
  return popcount32(hi) + popcount32(lo);
}

/**
 * Computes 64-bit difference hash (dHash) from a 9x8 grayscale row-major luma array.
 */
export function computeDHashFromGray9x8(luma72: ArrayLike<number>): string {
  let hi = 0;
  let lo = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const bit = luma72[y * 9 + x] > luma72[y * 9 + x + 1] ? 1 : 0;
      const idx = y * 8 + x;
      if (idx < 32) hi = ((hi << 1) | bit) >>> 0;
      else lo = ((lo << 1) | bit) >>> 0;
    }
  }
  return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
}

function normalizedCopyKey(ad: NormalizedAd): string {
  const t = String(ad.body || ad.title || "")
    .toLowerCase()
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .trim();
  return t.length >= 18 ? t.slice(0, 70) : "";
}

export function clusterAdsIntoConcepts(
  ads: NormalizedAd[],
  hashes: Record<string, string>,
): CreativeConcept[] {
  const n = ads.length;
  const parent = ads.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const hs = ads.map((a) => hashes[a.id] || "");
  const byCopy = new Map<string, number[]>();

  ads.forEach((a, i) => {
    const key = normalizedCopyKey(a);
    if (!key) return;
    const bucket = byCopy.get(key);
    if (!bucket) {
      byCopy.set(key, [i]);
      return;
    }
    for (const j of bucket) {
      if (!hs[i] || !hs[j] || hammingDistanceHex(hs[i], hs[j]) <= 20) {
        unite(j, i);
        break;
      }
    }
    bucket.push(i);
  });

  for (let i = 0; i < n; i++) {
    if (!hs[i]) continue;
    for (let j = i + 1; j < n; j++) {
      if (hs[j] && hammingDistanceHex(hs[i], hs[j]) <= 10) {
        unite(i, j);
      }
    }
  }

  const groups = new Map<number, NormalizedAd[]>();
  ads.forEach((a, i) => {
    const r = find(i);
    const arr = groups.get(r) ?? [];
    arr.push(a);
    groups.set(r, arr);
  });

  return [...groups.values()]
    .map((list, idx) => {
      const rep = [...list].sort(
        (a, b) => Number(b.active) - Number(a.active) || (b.days ?? 0) - (a.days ?? 0),
      )[0];
      const angleCounts: Record<string, number> = {};
      for (const item of list) {
        for (const ang of item.angles) {
          angleCounts[ang] = (angleCounts[ang] || 0) + 1;
        }
      }
      return {
        key: "c_" + rep.id,
        ads: list,
        rep,
        size: list.length,
        variants: list.reduce((sum, item) => sum + (item.versions || 1), 0),
        active: list.filter((item) => item.active).length,
        maxDays: Math.max(0, ...list.map((item) => item.days ?? 0)),
        formats: [...new Set(list.map((item) => item.format))],
        angles: Object.entries(angleCounts)
          .sort((a, b) => b[1] - a[1])
          .map(([name]) => name),
        winner: list.some((item) => item.badges.includes("winner")),
        idx,
      };
    })
    .sort((a, b) => b.size - a.size || b.maxDays - a.maxDays);
}

const HOUR_MS = 3_600_000;

export function buildVisitSnapshot(ads: NormalizedAd[], now = Date.now()): VisitSnapshot {
  const ids: Record<string, 0 | 1> = {};
  const offers = new Set<string>();
  const formats = new Set<string>();
  for (const a of ads) {
    ids[a.id] = a.active ? 1 : 0;
    if (a.active) {
      a.offers.filter((o) => !/^Price/.test(o)).forEach((o) => offers.add(o));
      formats.add(a.format);
    }
  }
  return { at: now, ids, offers: [...offers], formats: [...formats], count: ads.length };
}

export async function computeVisitDiff(
  pageId: string,
  ads: NormalizedAd[],
  complete: boolean,
  now = Date.now(),
): Promise<VisitDiffResult | null> {
  if (!pageId || ads.length === 0 || !chrome.storage?.local) return null;
  const key = "snap:" + pageId;
  const st = ((await chrome.storage.local.get(key))[key] as {
    last?: VisitSnapshot;
    prev?: VisitSnapshot;
  }) || {};
  const cur = buildVisitSnapshot(ads, now);

  if (!st.last) {
    st.last = cur;
  } else if (cur.at - st.last.at > HOUR_MS) {
    st.prev = st.last;
    st.last = cur;
  } else {
    st.last = {
      ...cur,
      ids: { ...st.last.ids, ...cur.ids },
      at: st.last.at,
      offers: [...new Set([...st.last.offers, ...cur.offers])],
      formats: [...new Set([...st.last.formats, ...cur.formats])],
    };
  }
  await chrome.storage.local.set({ [key]: st });

  const prev = st.prev;
  if (!prev) return { first: true };

  const newAds = ads.filter(
    (a) => a.start && a.start > prev.at - 86_400_000 && !(a.id in prev.ids),
  );
  const stopped = ads.filter((a) => !a.active && prev.ids[a.id] === 1).map((a) => a.id);
  if (complete && st.last) {
    for (const id of Object.keys(prev.ids)) {
      if (prev.ids[id] === 1 && !(id in st.last.ids)) stopped.push(id);
    }
  }
  const nowOffers = new Set(st.last.offers);
  const oldOffers = new Set(prev.offers);

  return {
    first: false,
    since: prev.at,
    newIds: new Set(newAds.map((a) => a.id)),
    newCount: newAds.length,
    stoppedCount: new Set(stopped).size,
    stoppedKnown: complete,
    offersAdded: [...nowOffers].filter((o) => !oldOffers.has(o)),
    offersRemoved: [...oldOffers].filter((o) => !nowOffers.has(o)),
    formatsAdded: st.last.formats.filter((f) => !prev.formats.includes(f)),
  };
}
