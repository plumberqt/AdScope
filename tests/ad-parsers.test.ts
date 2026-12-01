import { describe, expect, it } from "vitest";
import {
  decodeProtoNamedFields,
  detectAngles,
  detectOffers,
  goalFromButton,
  inferGoogleGoal,
  normalizeGoogleItem,
  normalizeMetaAd,
  parseGooglePreviewScript,
} from "../src/shared/ad-parsers.ts";
import { extractFacebookPageIdFromHtml } from "../src/background/page-resolver.ts";

describe("AdScope Meta & Google Ad Parsers", () => {
  it("normalizes Meta ad snapshots, badges, angles, offers, and UTM params", () => {
    const now = Date.UTC(2026, 5, 1);
    const thirtyDaysAgoSec = Math.floor((now - 30 * 86_400_000) / 1000);

    const ad = normalizeMetaAd(
      {
        ad_archive_id: "9988776655",
        start_date: thirtyDaysAgoSec,
        is_active: true,
        collation_count: 4,
        publisher_platform: ["FACEBOOK", "INSTAGRAM"],
        snapshot: {
          page_name: "Acme Glow",
          page_id: "1234567",
          cta_text: "Shop now",
          link_url: "https://www.acmeglow.com/products/serum?utm_campaign=summer_scale",
          body: {
            text: "Tired of dull skin? Get Flat 20% off with code GLOW20 + free shipping today!",
          },
          images: [{ original_image_url: "https://cdn.example.com/ad.jpg" }],
        },
      },
      now,
    );

    expect(ad.source).toBe("meta");
    expect(ad.days).toBe(30);
    expect(ad.badges).toContain("winner");
    expect(ad.badges).toContain("scaling");
    expect(ad.goal).toBe("sales");
    expect(ad.offers).toContain("20% off");
    expect(ad.offers).toContain("Code GLOW20");
    expect(ad.offers).toContain("Free shipping");
    expect(ad.angles).toContain("Problem / solution");
    expect(ad.utm.campaign).toBe("summer_scale");
  });

  it("normalizes Google Ads Transparency items, decodes preview script copy, and extracts FB page ID", () => {
    const gAd = normalizeGoogleItem(
      {
        kind: "search",
        c: {
          "1": "AR1234567890",
          "2": "CR9876543210",
          "4": 2,
          "6": { "1": "1760000000" },
          "7": { "1": "1762000000" },
          "12": "Acme Store",
          "14": "acmeglow.com",
        },
      },
      "IN",
    );

    expect(gAd.id).toBe("CR9876543210");
    expect(gAd.format).toBe("Image");
    expect(gAd.landing).toBe("acmeglow.com");

    const parsedScript = parseGooglePreviewScript(
      `var d = {"headline":"Flat 25% Off Shoes","description":"Free delivery across India","button_label":"Shop now","video_id":"dQw4w9WgXcQ"};`,
    );
    expect(parsedScript.headline).toBe("Flat 25% Off Shoes");
    expect(parsedScript.videoId).toBe("dQw4w9WgXcQ");

    expect(goalFromButton("Book Now")).toBe("leads");
    expect(inferGoogleGoal({ link: "https://wa.me/919999999999" }).goal).toBe("messages");
    expect(detectOffers("Buy 1 get 1 free").includes("Buy X Get Y")).toBe(true);
    expect(detectAngles("Why I started this brand in 2022")).toContain("Founder story");

    // Protobuf field 9 -> { 1: "headline", 2: { 1: "Hi" } }
    const protoSample = new Uint8Array([
      0x4a, 0x10, 0x0a, 0x08, 0x68, 0x65, 0x61, 0x64, 0x6c, 0x69, 0x6e, 0x65, 0x12, 0x04, 0x0a, 0x02, 0x48, 0x69,
    ]);
    expect(decodeProtoNamedFields(protoSample)).toEqual({ headline: "Hi" });

    expect(
      extractFacebookPageIdFromHtml('<meta property="og:title" content="Acme Brand"> "pageID":"5544332211"'),
    ).toEqual({ id: "5544332211", name: "Acme Brand" });
  });
});
