import React, { useState } from "react";
import { Bot, Eye, Send, Sparkles, X } from "lucide-react";
import type {
  AIHistoryMessage,
  AIImageInput,
  AIResponse,
  NormalizedAd,
  SavedAdRecord,
} from "../shared/types.ts";

function sendMsg<T>(msg: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(res as T);
    });
  });
}

function summarizeAdForPrompt(ad: NormalizedAd): string {
  return [
    `Brand: ${ad.pageName} (${ad.source === "google" ? "Google" : "Meta"})`,
    `Status: ${ad.active ? "Active" : "Stopped"} | Days running: ${ad.days ?? "unknown"} | Versions: ${ad.versions}`,
    `Format: ${ad.format} | CTA: ${ad.cta || "None"} | Goal: ${ad.goal || "unknown"}`,
    `Badges: ${ad.badges.join(", ") || "none"} | Angles: ${ad.angles.join(", ") || "none"}`,
    `Offers: ${ad.offers.join(", ") || "none"} | Landing: ${ad.landing || ad.link || "n/a"}`,
    `Hook: ${ad.hook || "-"}`,
    `Headline: ${ad.title || "-"}`,
    `Full Copy: ${ad.body || "-"}`,
  ].join("\n");
}

function summarizeBrandForPrompt(ads: NormalizedAd[]): string {
  const winners = ads.filter((a) => a.badges.includes("winner")).slice(0, 6);
  const sample = (winners.length ? winners : ads).slice(0, 12);
  const topLines = sample.map(
    (a, i) =>
      `${i + 1}. [${a.days ?? "?"}d | ${a.format} | v${a.versions} | ${a.badges.join("/") || "-"}] Hook: "${a.hook}" | CTA: "${a.cta}" | Offers: ${a.offers.join(", ") || "-"}`,
  );
  return `Total ads in view: ${ads.length} (Active: ${ads.filter((a) => a.active).length})\nSample Top Ads:\n${topLines.join("\n")}`;
}

export const AdChatDrawer: React.FC<{
  targetAd?: NormalizedAd | SavedAdRecord | null;
  brandAds?: NormalizedAd[];
  onClose?: () => void;
}> = ({ targetAd, brandAds = [], onClose }) => {
  const [messages, setMessages] = useState<Array<AIHistoryMessage & { meta?: string }>>([]);
  const [input, setInput] = useState("");
  const [includeVision, setIncludeVision] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const collectVisualImages = async (): Promise<AIImageInput[]> => {
    if (!includeVision || !targetAd) return [];
    const saved = targetAd as Partial<SavedAdRecord>;
    const imgs: AIImageInput[] = [];

    // 1. Video hook frames (already data URLs) if present
    for (const frame of (saved.frames ?? []).slice(0, 3)) {
      const m = frame.src.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
      if (m) {
        imgs.push({ mimeType: m[1] as AIImageInput["mimeType"], base64Data: m[2] });
      }
    }
    if (imgs.length > 0) return imgs;

    // 2. Saved permanent thumbnail data URL
    if (saved.thumbData) {
      const m = saved.thumbData.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
      if (m) {
        imgs.push({ mimeType: m[1] as AIImageInput["mimeType"], base64Data: m[2] });
        return imgs;
      }
    }

    // 3. Remote thumb URL fetched cleanly via background service worker
    if (targetAd.thumb) {
      try {
        const fetched = await sendMsg<{
          ok: boolean;
          mimeType?: AIImageInput["mimeType"];
          base64Data?: string;
        }>({ type: "ADSCOPE_FETCH_IMAGE_BASE64", url: targetAd.thumb });
        if (fetched?.ok && fetched.mimeType && fetched.base64Data) {
          imgs.push({ mimeType: fetched.mimeType, base64Data: fetched.base64Data });
        }
      } catch {
        // fallback cleanly to text-only prompt
      }
    }
    return imgs;
  };

  const ask = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || loading) return;
    setError(null);
    setLoading(true);

    const historyForModel: AIHistoryMessage[] = messages.map(({ role, content }) => ({
      role,
      content,
    }));
    setMessages((prev) => [...prev, { role: "user", content: clean }]);
    setInput("");

    try {
      const images = await collectVisualImages();
      const contextStr = targetAd
        ? summarizeAdForPrompt(targetAd)
        : summarizeBrandForPrompt(brandAds);

      const res = await sendMsg<AIResponse>({
        type: "ADSCOPE_AI_CHAT",
        request: {
          systemPrompt:
            "You are an expert performance creative strategist and direct-response ad analyst. Analyze ad hooks, visual composition (when screenshots/video hook frames are provided), offers, psychology, funnel alignment, and give specific actionable creative variations. Be concrete and concise.",
          userPrompt: `${messages.length === 0 ? `CONTEXT:\n${contextStr}\n\n` : ""}USER QUESTION: ${clean}`,
          history: historyForModel,
          images: images.length ? images : undefined,
          maxTokens: 1600,
          temperature: 0.4,
        },
      });

      if (!res?.ok) {
        setError(res?.error || "AI request failed. Add or check API keys in Swipe File -> Settings.");
      } else {
        const failovers = Math.max(0, (res.attempts?.length ?? 1) - 1);
        const meta = `${res.usedLabel || "AI"} (${res.usedModel || ""})${
          images.length ? ` • Vision (${images.length} img)` : " • Text"
        }${failovers ? ` • ${failovers} failover` : ""}`;
        setMessages((prev) => [...prev, { role: "assistant", content: res.text, meta }]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = targetAd
    ? [
        "Break down why this ad's hook & visuals work",
        "Write 5 better hook variations (keep the winning angle)",
        "Give a 15-sec UGC video script & shot list inspired by this",
      ]
    : [
        "Summarize this brand's winning ad patterns & core offers",
        "What creative gaps / untapped angles can we beat them on?",
        "Generate 5 counter-hooks to outperform their top ads",
      ];

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        background: "#0f172a",
        color: "#f8fafc",
        borderRadius: 12,
        border: "1px solid #1e293b",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "10px 12px",
          borderBottom: "1px solid #1e293b",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 13 }}>
          <Sparkles size={15} color="#38bdf8" />
          <span>{targetAd ? `AI Ad Chat: ${targetAd.pageName}` : `AI Brand Strategy (${brandAds.length} ads)`}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {targetAd && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "#94a3b8", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={includeVision}
                onChange={(e) => setIncludeVision(e.target.checked)}
              />
              <Eye size={12} /> Vision
            </label>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              style={{ border: 0, background: "transparent", color: "#94a3b8", cursor: "pointer" }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      <div style={{ padding: "8px 10px", display: "flex", flexWrap: "wrap", gap: 6, borderBottom: "1px solid #1e293b" }}>
        {quickPrompts.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void ask(q)}
            style={{
              fontSize: 11,
              padding: "4px 8px",
              borderRadius: 999,
              border: "1px solid #334155",
              background: "#1e293b",
              color: "#e2e8f0",
              cursor: "pointer",
            }}
          >
            {q}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
        {messages.length === 0 && (
          <div style={{ fontSize: 12, color: "#94a3b8", padding: 8 }}>
            Ask anything about {targetAd ? "this ad's copy, visuals, hook frames, or landing funnel" : "these loaded competitor ads"}. Uses your BYOK provider priority queue with auto-failover.
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.role === "user" ? "flex-end" : "flex-start",
              maxWidth: "92%",
              background: m.role === "user" ? "#0284c7" : "#1e293b",
              padding: "8px 10px",
              borderRadius: 10,
              fontSize: 12.5,
              whiteSpace: "pre-wrap",
              lineHeight: 1.45,
            }}
          >
            {m.role === "assistant" && m.meta && (
              <div style={{ fontSize: 10, color: "#38bdf8", marginBottom: 4, display: "flex", alignItems: "center", gap: 4 }}>
                <Bot size={11} /> {m.meta}
              </div>
            )}
            {m.content}
          </div>
        ))}
        {loading && <div style={{ fontSize: 12, color: "#38bdf8" }}>Analyzing with AI (auto-failover active)...</div>}
        {error && <div style={{ fontSize: 11.5, color: "#fda4af", background: "rgba(244,63,94,0.16)", padding: "6px 8px", borderRadius: 8 }}>{error}</div>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
        style={{ display: "flex", gap: 6, padding: 8, borderTop: "1px solid #1e293b", background: "#0b1120" }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={targetAd ? "Ask about hook, visuals, or rewrite..." : "Ask about competitor strategy..."}
          style={{
            flex: 1,
            height: 34,
            borderRadius: 8,
            border: "1px solid #334155",
            background: "#0f172a",
            color: "#f8fafc",
            padding: "0 10px",
            fontSize: 12,
          }}
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          style={{
            height: 34,
            padding: "0 12px",
            borderRadius: 8,
            border: 0,
            background: "#0284c7",
            color: "#fff",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
          }}
        >
          <Send size={13} />
        </button>
      </form>
    </div>
  );
};
