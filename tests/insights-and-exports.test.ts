import { describe, expect, it } from "vitest";
import { buildAdsCsv, buildJsonBackup } from "../src/shared/exports.ts";
import {
  clusterAdsIntoConcepts,
  computeDHashFromGray9x8,
  hammingDistanceHex,
} from "../src/shared/insights.ts";
import type { NormalizedAd, SavedAdRecord } from "../src/shared/types.ts";

function makeAd(id: string, body: string): NormalizedAd {
  return {
    id,
    source: "meta",
    pageName: "Acme",
    pageId: "1",
    start: 1000,
    end: null,
    active: true,
    days: 25,
    versions: 1,
    platforms: ["FB"],
    format: "Image",
    body,
    title: "Title",
    desc: "",
    cta: "Shop now",
    goal: "sales",
    goalWhy: 'from the "Shop now" button',
    link: "https://acme.test",
    landing: "acme.test",
    utm: {},
    hook: body.slice(0, 40),
    offers: [],
    angles: ["Offer-led"],
    media: [],
    thumb: "",
    badges: ["winner"],
    libraryUrl: `https://www.facebook.com/ads/library/?id=${id}`,
  };
}

describe("AdScope Insights & Exporters", () => {
  it("computes dHash, Hamming distance, and clusters ads by visual/copy similarity", () => {
    const grad = Array.from({ length: 72 }, (_, i) => i % 9);
    const hash = computeDHashFromGray9x8(grad);
    expect(hash).toBe("0000000000000000");
    expect(hammingDistanceHex("ffffffffffffffff", "0000000000000000")).toBe(64);
    expect(hammingDistanceHex("ff00ff00ff00ff00", "ff00ff00ff00ff01")).toBe(1);

    const ads = [
      makeAd("1", "Transform your sleep in 7 nights with our orthopedic pillow"),
      makeAd("2", "Transform your sleep in 7 nights with our orthopedic pillow"),
      makeAd("3", "Summer linen shirts crafted for breathable comfort"),
    ];
    const concepts = clusterAdsIntoConcepts(ads, {
      "1": "0000000000000000",
      "2": "0000000000000001",
      "3": "ffffffffffffffff",
    });

    expect(concepts).toHaveLength(2);
    expect(concepts[0].size).toBe(2);
    expect(concepts[0].winner).toBe(true);
  });

  it("escapes CSV formula-injection characters and produces valid JSON backup", () => {
    const saved: SavedAdRecord = {
      ...makeAd("101", "=HYPERLINK(\"http://evil\")"),
      savedAt: 123456,
      tags: ["ugc"],
      notes: "Strong hook",
      boards: ["b_1"],
      localMedia: 0,
      thumbData: "",
    };

    const csv = buildAdsCsv([saved], { b_1: "Winners" });
    expect(csv).toContain("\"'=HYPERLINK");
    expect(csv).toContain("Winners");

    const json = JSON.parse(
      buildJsonBackup([saved], { boards: [{ id: "b_1", name: "Winners", folderId: null, at: 1, used: 1 }], folders: [] }),
    );
    expect(json.version).toBe(1);
    expect(json.ads).toHaveLength(1);
    expect(json.boardsState.boards[0].name).toBe("Winners");
  });
});
