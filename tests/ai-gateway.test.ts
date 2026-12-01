import { describe, expect, it } from "vitest";
import { executeWithFailover } from "../src/background/ai/gateway.ts";
import { createProfileFromPreset, DEFAULT_SETTINGS } from "../src/shared/presets.ts";
import type { AdScopeSettings, AIProviderProfile } from "../src/shared/types.ts";

function jsonResp(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("AdScope Multi-Provider BYOK AI & Vision Failover", () => {
  it("forwards chat history + vision frames and fails over from 429 Gemini to OpenRouter", async () => {
    const gem = createProfileFromPreset("gemini", { id: "g1", apiKey: "gem_k", priority: 0 });
    const or = createProfileFromPreset("openrouter", { id: "o1", apiKey: "or_k", priority: 1 });
    const freellm = createProfileFromPreset("freellmapi", {
      id: "f1",
      apiKey: "free_k",
      supportsVision: false,
      priority: 0,
    });

    const settings: AdScopeSettings = { ...DEFAULT_SETTINGS, providers: [freellm, gem, or] };
    let updates = new Map<string, Partial<AIProviderProfile>>();
    const hitUrls: string[] = [];

    const res = await executeWithFailover(
      settings,
      {
        systemPrompt: "Ad strategist",
        userPrompt: "Analyze hook frames",
        history: [{ role: "user", content: "Hi" }],
        images: [{ mimeType: "image/jpeg", base64Data: "AAAA" }],
      },
      {
        nowFn: () => 500_000,
        onProfileUpdates: async (u) => {
          updates = u;
        },
        fetchFn: async (input) => {
          const url = String(input);
          hitUrls.push(url);
          if (url.includes("generativelanguage.googleapis.com")) {
            return jsonResp({ error: { message: "Quota hit" } }, 429, { "retry-after": "60" });
          }
          return jsonResp({
            choices: [{ message: { content: "Strong 0-1.5s problem callout." } }],
          });
        },
      },
    );

    expect(res.ok).toBe(true);
    expect(res.usedLabel).toBe("OpenRouter");
    expect(hitUrls.some((u) => u.includes("apifreellm"))).toBe(false);
    expect(updates.get("g1")?.cooldownUntil).toBe(560_000);
  });
});
