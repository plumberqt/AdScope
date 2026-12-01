import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BookMarked, ExternalLink, Radar, RefreshCw } from "lucide-react";
import { scanCurrentWebsiteInMain } from "../shared/site-scanner.ts";
import type { SiteAuditResult } from "../shared/types.ts";

function sendBg<T>(msg: unknown): Promise<T> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) resolve({ ok: false } as T);
      else resolve(res as T);
    });
  });
}

const PopupApp: React.FC = () => {
  const [audit, setAudit] = useState<SiteAuditResult | null>(null);
  const [tabId, setTabId] = useState<number | null>(null);
  const [country, setCountry] = useState("IN");
  const [includeStopped, setIncludeStopped] = useState(false);
  const [brandInput, setBrandInput] = useState("");
  const [fbLinkInput, setFbLinkInput] = useState("");
  const [resolvedFb, setResolvedFb] = useState<{ id: string; name: string } | null>(null);
  const [subTab, setSubTab] = useState<"ads" | "track" | "tech">("ads");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runScan = async (tid: number) => {
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: tid },
        world: "MAIN",
        func: scanCurrentWebsiteInMain,
      });
      if (res?.result) {
        setAudit(res.result);
        setBrandInput(res.result.brand || res.result.host.split(".")[0]);
        const savedKey = `domainPage:${res.result.host}`;
        const stored = (await chrome.storage.local.get(savedKey))[savedKey] as
          | { id: string; name: string }
          | undefined;
        if (stored?.id) {
          setResolvedFb(stored);
        } else if (res.result.fb.length > 0) {
          const r = await sendBg<{ ok: boolean; id?: string; name?: string }>({
            type: "ADSCOPE_RESOLVE_PAGE",
            slug: res.result.fb[0],
          });
          if (r?.ok && r.id) {
            setResolvedFb({ id: r.id, name: r.name || res.result.fb[0] });
          }
        }
      }
    } catch {
      setErrorMsg("Open an http(s) brand website first, then click AdScope.");
    }
  };

  useEffect(() => {
    void (async () => {
      const c = (await chrome.storage.local.get("country")).country as string | undefined;
      if (c) setCountry(c);
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !/^https?:/.test(tab.url || "")) {
        setErrorMsg("Open any website tab first to audit trackers and open its ads.");
        return;
      }
      setTabId(tab.id);
      await runScan(tab.id);
    })();
  }, []);

  const openMetaLibrary = () => {
    if (!audit) return;
    const brand = brandInput.trim() || audit.host;
    const params = new URLSearchParams({
      active_status: includeStopped ? "all" : "active",
      ad_type: "all",
      country,
      media_type: "all",
    });
    if (resolvedFb?.id) {
      params.set("view_all_page_id", resolvedFb.id);
      params.set("search_type", "page");
    } else {
      params.set("q", brand);
      params.set("search_type", "keyword_unordered");
    }
    void chrome.tabs.create({ url: `https://www.facebook.com/ads/library/?${params}`, active: true });
  };

  const openGoogleTransparency = () => {
    if (!audit) return;
    const reg = country === "ALL" ? "anywhere" : country;
    void chrome.tabs.create({
      url: `https://adstransparency.google.com/?region=${reg}&domain=${encodeURIComponent(audit.host)}`,
      active: true,
    });
  };

  const useCustomFb = async () => {
    if (!fbLinkInput.trim() || !audit) return;
    const r = await sendBg<{ ok: boolean; id?: string; name?: string }>({
      type: "ADSCOPE_RESOLVE_PAGE",
      slug: fbLinkInput.trim(),
    });
    if (r?.ok && r.id) {
      const rec = { id: r.id, name: r.name || fbLinkInput.trim() };
      setResolvedFb(rec);
      await chrome.storage.local.set({ [`domainPage:${audit.host}`]: rec });
    }
  };

  const healthItems: Array<[("ok" | "warn" | "bad"), string, string]> = audit
    ? [
        audit.pixels.length ? ["ok", "Meta Pixel", audit.pixels.join(", ")] : ["bad", "No Meta Pixel", "Missing Facebook pixel"],
        audit.gAds.length ? ["ok", "Google Ads", audit.gAds.join(", ")] : ["bad", "No Google Ads Tag", "Missing AW conversion/remarketing"],
        audit.ga4.length ? ["ok", "GA4", audit.ga4.join(", ")] : ["bad", "No GA4", "Missing Google Analytics 4"],
        audit.gtm.length ? ["ok", "Google Tag Manager", audit.gtm.join(", ")] : ["warn", "No GTM", "Hardcoded tags"],
        audit.sgtm || (audit.tech["Analytics & CRO"] || []).some((x) => /Stape|Elevar/.test(x))
          ? ["ok", "Server-side Tagging", audit.sgtm || "Stape / Elevar"]
          : ["warn", "Client-side Only", "No sGTM endpoint spotted"],
      ]
    : [];

  return (
    <div style={{ display: "grid", gap: 10, padding: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 800, fontSize: 15 }}>
          <Radar size={17} color="#0284c7" />
          <span>AdScope</span>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            onClick={() => void sendBg({ type: "ADSCOPE_OPEN_SWIPE" })}
            style={{
              height: 28,
              padding: "0 9px",
              borderRadius: 7,
              border: "1px solid #cbd5e1",
              background: "#fff",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            <BookMarked size={12} /> Swipe File
          </button>
          <select
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              void chrome.storage.local.set({ country: e.target.value });
            }}
            style={{ height: 28, borderRadius: 7, border: "1px solid #cbd5e1", padding: "0 6px", fontSize: 11.5 }}
          >
            <option value="IN">IN</option>
            <option value="US">US</option>
            <option value="GB">UK</option>
            <option value="AE">AE</option>
            <option value="ALL">All</option>
          </select>
        </div>
      </div>

      {errorMsg ? (
        <div style={{ padding: 14, background: "#fff", borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 12.5, color: "#475569" }}>
          {errorMsg}
        </div>
      ) : !audit ? (
        <div style={{ padding: 16, textAlign: "center", fontSize: 12.5, color: "#64748b" }}>Scanning website...</div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 4, borderBottom: "1px solid #e2e8f0", paddingBottom: 6 }}>
            {(["ads", "track", "tech"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSubTab(t)}
                style={{
                  flex: 1,
                  height: 30,
                  borderRadius: 8,
                  border: 0,
                  background: subTab === t ? "#0f172a" : "#e2e8f0",
                  color: subTab === t ? "#fff" : "#334155",
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: "pointer",
                  textTransform: "capitalize",
                }}
              >
                {t === "ads" ? "Ads Spy" : t === "track" ? "Tracking" : "Tech & Offers"}
              </button>
            ))}
          </div>

          {subTab === "ads" && (
            <div style={{ display: "grid", gap: 9 }}>
              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 10 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{audit.host}</div>
                <div style={{ fontSize: 11.5, color: resolvedFb ? "#059669" : "#64748b", marginTop: 2 }}>
                  {resolvedFb ? `✓ Matched Facebook Page: ${resolvedFb.name}` : "Auto-matches brand on Ad Library"}
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <button
                  type="button"
                  onClick={openMetaLibrary}
                  style={{
                    height: 54,
                    borderRadius: 10,
                    border: "1px solid #cbd5e1",
                    background: "#fff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Meta Ads <div style={{ fontSize: 11, fontWeight: 400, color: "#64748b" }}>FB + Instagram</div>
                </button>
                <button
                  type="button"
                  onClick={openGoogleTransparency}
                  style={{
                    height: 54,
                    borderRadius: 10,
                    border: "1px solid #cbd5e1",
                    background: "#fff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Google Ads <div style={{ fontSize: 11, fontWeight: 400, color: "#64748b" }}>Search & YouTube</div>
                </button>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <label>
                  <input
                    type="checkbox"
                    checked={includeStopped}
                    onChange={(e) => setIncludeStopped(e.target.checked)}
                  />{" "}
                  Include stopped ads
                </label>
                <button
                  type="button"
                  onClick={() => {
                    openGoogleTransparency();
                    openMetaLibrary();
                  }}
                  style={{ border: 0, background: "none", color: "#0284c7", fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                >
                  Open Both <ExternalLink size={11} />
                </button>
              </div>

              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, display: "grid", gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b" }}>Override Brand / Facebook Page</span>
                <input
                  value={brandInput}
                  onChange={(e) => setBrandInput(e.target.value)}
                  placeholder="Brand keyword"
                  style={{ height: 30, borderRadius: 7, border: "1px solid #cbd5e1", padding: "0 8px", fontSize: 12 }}
                />
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    value={fbLinkInput}
                    onChange={(e) => setFbLinkInput(e.target.value)}
                    placeholder="facebook.com/brandname"
                    style={{ flex: 1, height: 30, borderRadius: 7, border: "1px solid #cbd5e1", padding: "0 8px", fontSize: 12 }}
                  />
                  <button
                    type="button"
                    onClick={() => void useCustomFb()}
                    style={{ height: 30, padding: "0 10px", borderRadius: 7, border: "1px solid #cbd5e1", background: "#f1f5f9", fontWeight: 600, fontSize: 12, cursor: "pointer" }}
                  >
                    Match
                  </button>
                </div>
              </div>
            </div>
          )}

          {subTab === "track" && (
            <div style={{ display: "grid", gap: 8 }}>
              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, display: "grid", gap: 6 }}>
                {healthItems.map(([state, label, detail]) => (
                  <div key={label} style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                    <span style={{ fontWeight: 700, color: state === "ok" ? "#059669" : state === "warn" ? "#d97706" : "#e11d48" }}>
                      {state === "ok" ? "✓" : state === "warn" ? "!" : "✕"} {label}
                    </span>
                    <span style={{ color: "#64748b", maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {detail}
                    </span>
                  </div>
                ))}
              </div>
              {audit.dl.length > 0 && (
                <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, fontSize: 11.5 }}>
                  <strong>dataLayer events:</strong> {audit.dl.join(", ")}
                </div>
              )}
              <button
                type="button"
                onClick={() => tabId && void runScan(tabId)}
                style={{ height: 32, borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}
              >
                <RefreshCw size={12} /> Rescan Page
              </button>
            </div>
          )}

          {subTab === "tech" && (
            <div style={{ display: "grid", gap: 8 }}>
              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, display: "grid", gap: 6, fontSize: 12 }}>
                {Object.keys(audit.tech).length === 0 ? (
                  <span style={{ color: "#64748b" }}>No known storefront/martech scripts detected.</span>
                ) : (
                  Object.entries(audit.tech).map(([cat, list]) => (
                    <div key={cat}>
                      <strong>{cat}:</strong> <span style={{ color: "#334155" }}>{list.join(", ")}</span>
                    </div>
                  ))
                )}
                {audit.theme && <div><strong>Shopify Theme:</strong> {audit.theme}</div>}
              </div>

              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, fontSize: 12 }}>
                <strong>On-site Offers ({audit.offers.length}):</strong>
                {audit.offers.length === 0 ? (
                  <div style={{ color: "#64748b", marginTop: 4 }}>No promo banners found on this page.</div>
                ) : (
                  <ul style={{ margin: "6px 0 0 16px", padding: 0 }}>
                    {audit.offers.map((o, i) => (
                      <li key={i}>{o}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

createRoot(document.getElementById("app")!).render(<PopupApp />);
