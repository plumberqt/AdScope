import { PROVIDER_PRESETS } from "../../shared/presets.ts";
import type {
  AdScopeSettings,
  AIAttemptLog,
  AIProviderProfile,
  AIRequest,
  AIResponse,
} from "../../shared/types.ts";

export interface GatewayDeps {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  onProfileUpdates?: (updates: Map<string, Partial<AIProviderProfile>>) => Promise<void>;
}

const FAILOVER_HTTP_STATUSES = new Set([401, 402, 403, 408, 409, 429]);

export function shouldFailoverStatus(status: number): boolean {
  return FAILOVER_HTTP_STATUSES.has(status) || status >= 500;
}

export function extractJsonFromText(rawText: string): unknown | undefined {
  const trimmed = rawText.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fence?.[1]) {
      try {
        return JSON.parse(fence[1].trim());
      } catch {
        // continue
      }
    }
    const objStart = trimmed.indexOf("{");
    const arrStart = trimmed.indexOf("[");
    const pairs: Array<[number, string]> = [];
    if (objStart >= 0) pairs.push([objStart, "}"]);
    if (arrStart >= 0) pairs.push([arrStart, "]"]);
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [start, closeChar] of pairs) {
      const end = trimmed.lastIndexOf(closeChar);
      if (end > start) {
        try {
          return JSON.parse(trimmed.slice(start, end + 1));
        } catch {
          // continue
        }
      }
    }
    return undefined;
  }
}

function normalizeOpenAIUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
}

function computeCooldownMs(
  status: number | undefined,
  retryAfter: string | null,
  defaultSeconds: number,
): number {
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 15 * 60_000);
  }
  if (status === 401 || status === 402 || status === 403) return 10 * 60_000;
  if (status === 429) return Math.max(15, defaultSeconds) * 1000;
  return 30_000;
}

function formatErrorBody(status: number, raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === "string") return `HTTP ${status}: ${parsed.error}`;
    if (parsed.error?.message) return `HTTP ${status}: ${parsed.error.message}`;
    if (parsed.message) return `HTTP ${status}: ${parsed.message}`;
  } catch {
    // ignore
  }
  const snippet = raw.trim().slice(0, 180);
  return snippet ? `HTTP ${status}: ${snippet}` : `HTTP ${status}`;
}

async function callGemini(
  profile: AIProviderProfile,
  request: AIRequest,
  fetchFn: typeof fetch,
  signal: AbortSignal,
) {
  const base = profile.baseUrl.trim().replace(/\/+$/, "");
  const url = `${base}/models/${encodeURIComponent(profile.model.trim())}:generateContent?key=${encodeURIComponent(profile.apiKey.trim())}`;

  const contents = (request.history ?? []).map((msg) => ({
    role: msg.role === "assistant" ? "model" : "user",
    parts: [{ text: msg.content }],
  }));

  const currentParts: Array<Record<string, unknown>> = [{ text: request.userPrompt }];
  for (const img of request.images ?? []) {
    currentParts.push({
      inlineData: { mimeType: img.mimeType, data: img.base64Data },
    });
  }
  contents.push({ role: "user", parts: currentParts as Array<{ text: string }> });

  const res = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(profile.extraHeaders ?? {}) },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: request.systemPrompt }] },
      contents,
      generationConfig: {
        temperature: request.temperature ?? 0.3,
        maxOutputTokens: request.maxTokens ?? 2048,
        ...(request.jsonMode ? { responseMimeType: "application/json" } : {}),
      },
    }),
    signal,
  });

  const retryAfter = res.headers.get("retry-after");
  const raw = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, text: "", error: formatErrorBody(res.status, raw), retryAfter };
  }
  const json = JSON.parse(raw) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
  if (!text) return { ok: false, status: 502, text: "", error: "Empty response from Gemini.", retryAfter };
  return { ok: true, status: res.status, text, retryAfter };
}

async function callAnthropic(
  profile: AIProviderProfile,
  request: AIRequest,
  fetchFn: typeof fetch,
  signal: AbortSignal,
) {
  const base = profile.baseUrl.trim().replace(/\/+$/, "");
  const url = base.endsWith("/messages") ? base : `${base}/messages`;

  const messages: Array<{ role: "user" | "assistant"; content: string | Array<Record<string, unknown>> }> = (
    request.history ?? []
  ).map((m) => ({ role: m.role, content: m.content }));

  const currentContent: Array<Record<string, unknown>> = [];
  for (const img of request.images ?? []) {
    currentContent.push({
      type: "image",
      source: { type: "base64", media_type: img.mimeType, data: img.base64Data },
    });
  }
  currentContent.push({ type: "text", text: request.userPrompt });
  messages.push({ role: "user", content: currentContent });

  const res = await fetchFn(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": profile.apiKey.trim(),
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
      ...(profile.extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model: profile.model.trim(),
      max_tokens: request.maxTokens ?? 2048,
      temperature: request.temperature ?? 0.3,
      system: request.systemPrompt,
      messages,
    }),
    signal,
  });

  const retryAfter = res.headers.get("retry-after");
  const raw = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, text: "", error: formatErrorBody(res.status, raw), retryAfter };
  }
  const data = JSON.parse(raw) as { content?: Array<{ type?: string; text?: string }> };
  const text = data.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim() ?? "";
  if (!text) return { ok: false, status: 502, text: "", error: "Empty response from Anthropic.", retryAfter };
  return { ok: true, status: res.status, text, retryAfter };
}

async function callOpenAICompatible(
  profile: AIProviderProfile,
  request: AIRequest,
  fetchFn: typeof fetch,
  signal: AbortSignal,
  allowResponseFormat = true,
): Promise<{ ok: boolean; status: number; text: string; error?: string; retryAfter: string | null }> {
  const url = normalizeOpenAIUrl(profile.baseUrl);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(profile.extraHeaders ?? {}),
  };
  if (profile.apiKey.trim()) headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  if (profile.presetId === "openrouter") {
    headers["HTTP-Referer"] = "https://github.com/adscope/adscope";
    headers["X-Title"] = "AdScope Extension";
  }

  const messages: Array<{ role: string; content: string | Array<Record<string, unknown>> }> = [
    { role: "system", content: request.systemPrompt },
    ...(request.history ?? []).map((m) => ({ role: m.role, content: m.content })),
  ];

  const userContent =
    request.images && request.images.length > 0
      ? [
          { type: "text", text: request.userPrompt },
          ...request.images.map((img) => ({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.base64Data}` },
          })),
        ]
      : request.userPrompt;
  messages.push({ role: "user", content: userContent });

  const payload: Record<string, unknown> = {
    model: profile.model.trim(),
    temperature: request.temperature ?? 0.3,
    max_tokens: request.maxTokens ?? 2048,
    messages,
  };
  if (request.jsonMode && allowResponseFormat) {
    payload.response_format = { type: "json_object" };
  }

  const res = await fetchFn(url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  const retryAfter = res.headers.get("retry-after");
  const raw = await res.text();

  if (
    res.status === 400 &&
    allowResponseFormat &&
    request.jsonMode &&
    /response_format|json_object/i.test(raw)
  ) {
    return callOpenAICompatible(profile, request, fetchFn, signal, false);
  }
  if (!res.ok) {
    return { ok: false, status: res.status, text: "", error: formatErrorBody(res.status, raw), retryAfter };
  }

  const data = JSON.parse(raw) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  const text = Array.isArray(content)
    ? content.map((p) => p.text ?? "").join("").trim()
    : (content ?? "").trim();

  if (!text) return { ok: false, status: 502, text: "", error: `Empty response from ${profile.label}.`, retryAfter };
  return { ok: true, status: res.status, text, retryAfter };
}

export async function callSingleProfile(
  profile: AIProviderProfile,
  request: AIRequest,
  fetchFn: typeof fetch = fetch,
) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutMs = profile.timeoutMs ?? 45_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const out =
      profile.protocol === "gemini"
        ? await callGemini(profile, request, fetchFn, controller.signal)
        : profile.protocol === "anthropic"
          ? await callAnthropic(profile, request, fetchFn, controller.signal)
          : await callOpenAICompatible(profile, request, fetchFn, controller.signal);
    return { ...out, durationMs: Date.now() - startedAt };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      status: isAbort ? 408 : 503,
      text: "",
      error: isAbort ? `Timeout after ${Math.round(timeoutMs / 1000)}s` : err instanceof Error ? err.message : String(err),
      retryAfter: null,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function executeWithFailover(
  settings: AdScopeSettings,
  request: AIRequest,
  deps: GatewayDeps = {},
): Promise<AIResponse> {
  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.nowFn ?? (() => Date.now());
  const currentNow = now();
  const needsVision = Boolean(request.images && request.images.length > 0);
  const attempts: AIAttemptLog[] = [];
  const updates = new Map<string, Partial<AIProviderProfile>>();

  if (!settings.aiEnabled) {
    return {
      ok: false,
      text: "",
      attempts,
      error: "BYOK AI is disabled in Settings.",
    };
  }

  const eligible = settings.providers
    .slice()
    .sort((a, b) => a.priority - b.priority)
    .filter((p) => {
      if (!p.enabled) return false;
      const preset = PROVIDER_PRESETS[p.presetId];
      if (preset?.requiresApiKey && !p.apiKey.trim()) return false;
      if (needsVision && !p.supportsVision) return false;
      if (p.cooldownUntil && p.cooldownUntil > currentNow) return false;
      return true;
    });

  if (eligible.length === 0) {
    return {
      ok: false,
      text: "",
      attempts,
      error: needsVision
        ? "No active vision-capable AI provider configured (add Gemini, OpenAI, Anthropic, OpenRouter, NVIDIA, etc.)."
        : "No active AI provider configured (add at least one API key in AI Settings).",
    };
  }

  for (const profile of eligible) {
    const res = await callSingleProfile(profile, request, fetchFn);
    attempts.push({
      profileId: profile.id,
      label: profile.label,
      model: profile.model,
      ok: res.ok,
      status: res.status,
      reason: res.error,
      durationMs: res.durationMs,
    });

    if (res.ok) {
      updates.set(profile.id, {
        cooldownUntil: undefined,
        lastError: undefined,
        lastStatus: res.status ?? 200,
        lastUsedAt: now(),
      });
      await deps.onProfileUpdates?.(updates);
      return {
        ok: true,
        text: res.text,
        json: request.jsonMode ? extractJsonFromText(res.text) : undefined,
        usedProfileId: profile.id,
        usedLabel: profile.label,
        usedModel: profile.model,
        attempts,
      };
    }

    const status = res.status ?? 503;
    const cooldownMs = computeCooldownMs(status, res.retryAfter, settings.failoverCooldownSeconds);
    updates.set(profile.id, {
      cooldownUntil: shouldFailoverStatus(status) ? now() + cooldownMs : undefined,
      lastError: res.error ?? `Failed with status ${status}`,
      lastStatus: status,
      lastUsedAt: now(),
    });
  }

  await deps.onProfileUpdates?.(updates);
  return {
    ok: false,
    text: "",
    attempts,
    error: `All ${attempts.length} provider attempt(s) failed. Last: ${attempts[attempts.length - 1]?.reason ?? "unknown error"}`,
  };
}
