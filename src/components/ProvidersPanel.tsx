import React, { useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Eye, EyeOff, Plus, RefreshCw, Trash2, Zap } from "lucide-react";
import { createProfileFromPreset, PROVIDER_PRESETS } from "../shared/presets.ts";
import type { AdScopeSettings, AIProviderProfile, ProviderPresetId } from "../shared/types.ts";

const PRESET_LIST: ProviderPresetId[] = [
  "gemini",
  "openai",
  "anthropic",
  "nvidia",
  "openrouter",
  "omniroute",
  "freellmapi",
  "groq",
  "ollama",
  "custom",
];

function sendMsg<T>(msg: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(res as T);
    });
  });
}

export const ProvidersPanel: React.FC<{
  settings: AdScopeSettings;
  onChange: (next: AdScopeSettings) => Promise<void>;
  onClearCooldowns: () => Promise<void>;
}> = ({ settings, onChange, onClearCooldowns }) => {
  const [preset, setPreset] = useState<ProviderPresetId>("gemini");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [tests, setTests] = useState<Record<string, { loading: boolean; ok?: boolean; text?: string }>>({});

  const addProvider = () => {
    const profile = createProfileFromPreset(preset, { priority: settings.providers.length });
    void onChange({ ...settings, providers: [...settings.providers, profile] });
  };

  const patchProvider = (id: string, patch: Partial<AIProviderProfile>) => {
    void onChange({
      ...settings,
      providers: settings.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  };

  const removeProvider = (id: string) => {
    void onChange({
      ...settings,
      providers: settings.providers.filter((p) => p.id !== id).map((p, idx) => ({ ...p, priority: idx })),
    });
  };

  const moveProvider = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= settings.providers.length) return;
    const copy = settings.providers.slice();
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    void onChange({ ...settings, providers: copy.map((p, i) => ({ ...p, priority: i })) });
  };

  const testProvider = async (profile: AIProviderProfile) => {
    setTests((prev) => ({ ...prev, [profile.id]: { loading: true } }));
    try {
      const res = await sendMsg<{ ok: boolean; text?: string; error?: string; durationMs?: number }>({
        type: "ADSCOPE_AI_TEST_PROFILE",
        profile,
      });
      setTests((prev) => ({
        ...prev,
        [profile.id]: {
          loading: false,
          ok: res.ok,
          text: res.ok ? `OK (${res.durationMs ?? 0}ms): ${res.text}` : res.error || "Failed",
        },
      }));
    } catch (err) {
      setTests((prev) => ({
        ...prev,
        [profile.id]: {
          loading: false,
          ok: false,
          text: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  };

  const now = Date.now();
  const hasCooldowns = settings.providers.some((p) => p.cooldownUntil && p.cooldownUntil > now);

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div>
          <strong style={{ fontSize: 13 }}>BYOK AI Providers & Auto-Failover</strong>
          <div style={{ fontSize: 11.5, color: "#64748b" }}>
            Optional: add multiple API keys (Gemini, OpenAI, Claude, NVIDIA, OpenRouter, OmniRoute, FreeLLMAPI, Groq, Ollama). On 429/quota errors, AdScope auto-switches to the next key.
          </div>
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={settings.aiEnabled}
            onChange={(e) => void onChange({ ...settings, aiEnabled: e.target.checked })}
          />
          AI Enabled
        </label>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <select
          value={preset}
          onChange={(e) => setPreset(e.target.value as ProviderPresetId)}
          style={{ flex: 1, height: 34, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px" }}
        >
          {PRESET_LIST.map((id) => (
            <option key={id} value={id}>
              {PROVIDER_PRESETS[id].name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={addProvider}
          style={{
            height: 34,
            padding: "0 12px",
            borderRadius: 8,
            border: 0,
            background: "#0f172a",
            color: "#fff",
            fontWeight: 600,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          <Plus size={14} /> Add Key
        </button>
        {hasCooldowns && (
          <button
            type="button"
            onClick={() => void onClearCooldowns()}
            style={{
              height: 34,
              padding: "0 10px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: "#fff",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            <RefreshCw size={13} /> Reset Cooldowns
          </button>
        )}
      </div>

      {settings.providers.map((p, idx) => {
        const presetMeta = PROVIDER_PRESETS[p.presetId];
        const inCooldown = Boolean(p.cooldownUntil && p.cooldownUntil > now);
        const testRes = tests[p.id];
        return (
          <div
            key={p.id}
            style={{
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: 10,
              background: "#f8fafc",
              display: "grid",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 12.5 }}>
                #{idx + 1} {p.label} <span style={{ color: "#64748b", fontWeight: 400 }}>({p.protocol})</span>
              </strong>
              <div style={{ display: "flex", gap: 4 }}>
                <button type="button" disabled={idx === 0} onClick={() => moveProvider(idx, -1)}>
                  <ArrowUp size={12} />
                </button>
                <button
                  type="button"
                  disabled={idx === settings.providers.length - 1}
                  onClick={() => moveProvider(idx, 1)}
                >
                  <ArrowDown size={12} />
                </button>
                <button type="button" onClick={() => removeProvider(p.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            {inCooldown && (
              <div style={{ fontSize: 11, color: "#b45309", background: "#fef3c7", padding: "4px 8px", borderRadius: 6 }}>
                Cooldown ({Math.ceil(((p.cooldownUntil ?? 0) - now) / 1000)}s): {p.lastError}
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              <input
                value={p.label}
                placeholder="Label"
                onChange={(e) => patchProvider(p.id, { label: e.target.value })}
                style={{ height: 30, padding: "0 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
              />
              <input
                value={p.model}
                placeholder="Model"
                list={`adscope_models_${p.id}`}
                onChange={(e) => patchProvider(p.id, { model: e.target.value })}
                style={{ height: 30, padding: "0 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
              />
              <datalist id={`adscope_models_${p.id}`}>
                {(presetMeta?.suggestedModels ?? []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <input
              value={p.baseUrl}
              placeholder="Base URL"
              onChange={(e) => patchProvider(p.id, { baseUrl: e.target.value })}
              style={{ height: 30, padding: "0 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
            />

            <div style={{ display: "flex", gap: 6 }}>
              <input
                type={revealed[p.id] ? "text" : "password"}
                value={p.apiKey}
                placeholder={presetMeta?.requiresApiKey ? "Paste API Key..." : "Optional for Ollama"}
                onChange={(e) => patchProvider(p.id, { apiKey: e.target.value })}
                style={{ flex: 1, height: 30, padding: "0 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
              />
              <button
                type="button"
                onClick={() => setRevealed((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
              >
                {revealed[p.id] ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                disabled={testRes?.loading}
                onClick={() => void testProvider(p)}
                style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "0 10px" }}
              >
                <Zap size={12} /> {testRes?.loading ? "..." : "Test"}
              </button>
            </div>

            <div style={{ display: "flex", gap: 14, fontSize: 11.5 }}>
              <label>
                <input
                  type="checkbox"
                  checked={p.enabled}
                  onChange={(e) => patchProvider(p.id, { enabled: e.target.checked })}
                />{" "}
                Enabled
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={p.supportsVision}
                  onChange={(e) => patchProvider(p.id, { supportsVision: e.target.checked })}
                />{" "}
                Vision (analyze ad images & video frames)
              </label>
            </div>

            {testRes && !testRes.loading && (
              <div
                style={{
                  fontSize: 11,
                  color: testRes.ok ? "#059669" : "#dc2626",
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <CheckCircle2 size={12} /> {testRes.text}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
