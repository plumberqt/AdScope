import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, MessageSquare, Radar, Sparkles, X } from "lucide-react";
import { AdChatDrawer } from "../../components/AdChatDrawer.tsx";
import {
  ALL_ANGLES,
  finalizeGoogleAd,
  GOAL_DEFS,
  NO_ANGLE,
  normalizeGoogleItem,
  normalizeMetaAd,
} from "../../shared/ad-parsers.ts";
import { buildAdsCsv, downloadBlobText, exportAdsToXlsx } from "../../shared/exports.ts";
import { clusterAdsIntoConcepts, computeVisitDiff } from "../../shared/insights.ts";
import type { AdSource, CreativeConcept, NormalizedAd, VisitDiffResult } from "../../shared/types.ts";
import { CARD_STRIP_CSS, PANEL_SHADOW_CSS } from "./shared-panel-css.ts";

function sendBg<T>(msg: unknown): Promise<T> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) resolve({ ok: false } as T);
        else resolve(res as T);
      });
    } catch {
      resolve({ ok: false } as T);
    }
  });
}

function getSafeName(s: string) {
  return String(s || "brand").replace(/[^\w\- ]+/g, "").trim().slice(0, 40) || "brand";
}

function countByKey(list: NormalizedAd[], fn: (ad: NormalizedAd) => string | string[]) {
  const m = new Map<string, number>();
  for (const ad of list) {
    const res = fn(ad);
    const vals = Array.isArray(res) ? res : [res];
    for (const v of vals) {
      if (v) m.set(v, (m.get(v) || 0) + 1);
    }
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export const AdLibraryDrawer: React.FC<{ source: AdSource }> = ({ source }) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"overview" | "concepts" | "ads" | "ai">("overview");
  const [adsMap, setAdsMap] = useState<Map<string, NormalizedAd>>(() => new Map());
  const [selectedAdv, setSelectedAdv] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "STOPPED">("ALL");
  const [formatFilter, setFormatFilter] = useState<string>("ALL");
  const [badgeFilter, setBadgeFilter] = useState<string>("ALL");
  const [angleFilter, setAngleFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<"days" | "newest" | "versions">("days");
  const [conceptKey, setConceptKey] = useState<string>("");
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const [hashes, setHashes] = useState<Record<string, string>>({});
  const [visitDiff, setVisitDiff] = useState<VisitDiffResult | null>(null);
  const [scrolling, setScrolling] = useState(false);
  const [aiTargetAd, setAiTargetAd] = useState<NormalizedAd | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const scrollingRef = useRef(false);
  const adsRef = useRef(adsMap);
  adsRef.current = adsMap;
  const savedRef = useRef(savedIds);
  savedRef.current = savedIds;

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  };

  // Load saved swipe IDs & watch storage changes
  useEffect(() => {
    chrome.storage.local.get(null, (all) => {
      const next = new Set<string>();
      for (const k of Object.keys(all)) {
        if (k.startsWith("swipe:")) next.add(k.slice(6));
      }
      setSavedIds(next);
    });
    const listener = (changes: Record<string, chrome.storage.StorageChange>) => {
      let dirty = false;
      const copy = new Set(savedRef.current);
      for (const k of Object.keys(changes)) {
        if (!k.startsWith("swipe:")) continue;
        dirty = true;
        if (changes[k].newValue) copy.add(k.slice(6));
        else copy.delete(k.slice(6));
      }
      if (dirty) setSavedIds(copy);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  // Listen to MAIN world hook messages
  useEffect(() => {
    const hookSource = source === "meta" ? "adscope-meta-hook" : "adscope-google-hook";
    const panelSource = source === "meta" ? "adscope-meta-panel" : "adscope-google-panel";

    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || !e.data || e.data.source !== hookSource) return;

      if (source === "meta" && Array.isArray(e.data.ads)) {
        setAdsMap((prev) => {
          const next = new Map(prev);
          for (const raw of e.data.ads as Array<Record<string, unknown>>) {
            try {
              const norm = normalizeMetaAd(raw);
              next.set(norm.id, norm);
            } catch {
              // skip malformed ad
            }
          }
          return next;
        });
      } else if (source === "google" && Array.isArray(e.data.items)) {
        const reg = new URL(location.href).searchParams.get("region") || "";
        const toEnrich: NormalizedAd[] = [];
        setAdsMap((prev) => {
          const next = new Map(prev);
          for (const it of e.data.items as Array<Record<string, unknown>>) {
            try {
              const norm = normalizeGoogleItem(it, reg);
              const existing = next.get(norm.id);
              const merged = existing
                ? finalizeGoogleAd({
                    ...existing,
                    ...norm,
                    title: existing.title || norm.title,
                    body: existing.body || norm.body,
                    cta: existing.cta || norm.cta,
                    enriched: existing.enriched,
                  })
                : norm;
              next.set(merged.id, merged);
              if (!merged.enriched && (merged.preview || /simgad/.test(merged.image || ""))) {
                toEnrich.push(merged);
              }
            } catch {
              // skip
            }
          }
          return next;
        });

        // Enrich Google creative preview scripts / gzip protobuf
        for (const ad of toEnrich.slice(0, 12)) {
          void sendBg<{ ok: boolean; headline?: string; description?: string; visurl?: string; cta?: string; videoId?: string; image?: string }>({
            type: "ADSCOPE_GOOGLE_PREVIEW",
            url: ad.preview || "",
            image: ad.image || "",
          }).then((res) => {
            if (!res?.ok) return;
            setAdsMap((prev) => {
              const cur = prev.get(ad.id);
              if (!cur) return prev;
              const next = new Map(prev);
              next.set(
                ad.id,
                finalizeGoogleAd({
                  ...cur,
                  title: res.headline || cur.title,
                  body: res.description || cur.body,
                  visurl: res.visurl || cur.desc,
                  cta: res.cta || cur.cta,
                  videoId: res.videoId || cur.videoId,
                  image: res.image || cur.image,
                  enriched: true,
                }),
              );
              return next;
            });
          });
        }
      }
    };

    window.addEventListener("message", onMessage);
    window.postMessage({ source: panelSource, type: "hello" }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, [source]);

  const allAds = useMemo(() => [...adsMap.values()], [adsMap]);

  const advertisers = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; n: number }>();
    for (const ad of allAds) {
      const key = source === "google" ? ad.pageId : ad.pageName;
      const cur = counts.get(key) || { id: key, name: ad.pageName || key, n: 0 };
      cur.n++;
      if (ad.pageName && !cur.name) cur.name = ad.pageName;
      counts.set(key, cur);
    }
    return [...counts.values()].sort((a, b) => b.n - a.n);
  }, [allAds, source]);

  useEffect(() => {
    if (!selectedAdv && advertisers.length > 0) {
      setSelectedAdv(advertisers[0].id);
    }
  }, [advertisers, selectedAdv]);

  const advAds = useMemo(() => {
    if (!selectedAdv || selectedAdv === "__all") return allAds;
    return allAds.filter((a) => (source === "google" ? a.pageId : a.pageName) === selectedAdv);
  }, [allAds, selectedAdv, source]);

  // Compute visit diff & perceptual dHashes when ads load
  useEffect(() => {
    if (advAds.length === 0) return;
    const pid = advAds[0]?.pageId || selectedAdv;
    void computeVisitDiff(pid, advAds, false).then((d) => {
      if (d) setVisitDiff(d);
    });

    const missingHash = advAds
      .filter((a) => a.thumb && !(a.id in hashes))
      .slice(0, 40)
      .map((a) => ({ id: a.id, url: a.thumb }));
    if (missingHash.length > 0) {
      void sendBg<{ ok: boolean; hashes?: Record<string, string> }>({
        type: "ADSCOPE_HASH_IMAGES",
        items: missingHash,
      }).then((res) => {
        if (res?.ok && res.hashes) {
          setHashes((prev) => ({ ...prev, ...res.hashes }));
        }
      });
    }
  }, [advAds.length, selectedAdv]);

  const concepts = useMemo<CreativeConcept[]>(
    () => clusterAdsIntoConcepts(advAds, hashes),
    [advAds, hashes],
  );

  const filteredAds = useMemo(() => {
    let list = advAds.slice();
    if (statusFilter === "ACTIVE") list = list.filter((a) => a.active);
    if (statusFilter === "STOPPED") list = list.filter((a) => !a.active);
    if (formatFilter !== "ALL") list = list.filter((a) => a.format === formatFilter);
    if (badgeFilter === "since") list = list.filter((a) => visitDiff?.newIds?.has(a.id));
    else if (badgeFilter !== "ALL") list = list.filter((a) => a.badges.includes(badgeFilter as NormalizedAd["badges"][number]));
    if (angleFilter !== "ALL") list = list.filter((a) => a.angles.includes(angleFilter));
    if (conceptKey) {
      const c = concepts.find((x) => x.key === conceptKey);
      const ids = new Set(c ? c.ads.map((a) => a.id) : []);
      list = list.filter((a) => ids.has(a.id));
    }
    list.sort((a, b) => {
      if (sortBy === "newest") return (b.start ?? 0) - (a.start ?? 0);
      if (sortBy === "versions") return b.versions - a.versions || (b.days ?? 0) - (a.days ?? 0);
      return (b.days ?? 0) - (a.days ?? 0);
    });
    return list;
  }, [advAds, statusFilter, formatFilter, badgeFilter, angleFilter, conceptKey, concepts, sortBy, visitDiff]);

  const toggleSaveAd = async (ad: NormalizedAd) => {
    if (savedRef.current.has(ad.id)) {
      await chrome.storage.local.remove("swipe:" + ad.id);
      showToast("Removed from Swipe File");
      return;
    }
    const res = await sendBg<{ ok: boolean }>({ type: "ADSCOPE_SAVE_AD", ad });
    showToast(res?.ok ? "Saved offline to Swipe File" : "Save failed");
  };

  const downloadAdMedia = async (ad: NormalizedAd) => {
    if (!ad.media.length) {
      if (ad.youtube) window.open(ad.youtube, "_blank", "noopener");
      else showToast("No downloadable image/video found on this ad");
      return;
    }
    const items = ad.media.map((m, i) => ({
      url: m.url,
      filename: `AdScope/${getSafeName(ad.pageName)}/${ad.id}_${i + 1}.${m.type === "video" ? "mp4" : "jpg"}`,
    }));
    await sendBg({ type: "ADSCOPE_DOWNLOAD", items });
    showToast(`Downloading ${items.length} file(s) to Downloads/AdScope`);
  };

  const copyAdText = async (ad: NormalizedAd) => {
    const txt = [ad.title, ad.body, ad.cta && `CTA: ${ad.cta}`, ad.link].filter(Boolean).join("\n\n");
    await navigator.clipboard.writeText(txt || ad.libraryUrl);
    showToast("Ad text copied");
  };

  // Decorate native Meta/Google cards on page with Shadow DOM strips
  useEffect(() => {
    const strips = new Map<ShadowRoot, string>();
    const SKIP_TAG = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA|INPUT)$/;

    const renderStrip = (sr: ShadowRoot, id: string) => {
      const ad = adsRef.current.get(id);
      const rootEl = sr.getElementById("c");
      if (!rootEl) return;
      if (!ad) {
        rootEl.innerHTML = `<div class="bar"><div class="info"><span class="lbl">AdScope</span><span>Waiting for ad payload...</span></div></div>`;
        return;
      }
      const isSaved = savedRef.current.has(ad.id);
      rootEl.innerHTML = `<div class="bar">
        <div class="info">
          <span class="lbl">AdScope • ${ad.days ? `${ad.days}d` : "-"}</span>
          ${ad.badges.map((b) => `<span class="tag ${b}">${b}</span>`).join("")}
          <span class="tag">${ad.format}</span>
          ${ad.angles[0] && ad.angles[0] !== NO_ANGLE ? `<span class="tag">${ad.angles[0]}</span>` : ""}
        </div>
        <div class="acts">
          <button data-act="save" class="${isSaved ? "saved" : ""}">${isSaved ? "Saved" : "Save"}</button>
          <button data-act="dl" ${ad.media.length || ad.youtube ? "" : "disabled"}>Download</button>
          <button data-act="copy">Copy</button>
          <button data-act="ai" class="ai">AI Chat</button>
        </div>
      </div>`;
    };

    const decorateCards = () => {
      if (!document.body) return;
      if (source === "meta") {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
          acceptNode: (n) =>
            n.nodeValue && n.nodeValue.includes("Library ID") && n.parentElement && !SKIP_TAG.test(n.parentElement.tagName)
              ? NodeFilter.FILTER_ACCEPT
              : NodeFilter.FILTER_SKIP,
        });
        let node: Node | null;
        while ((node = walker.nextNode())) {
          const parentEl = node.parentElement;
          if (!parentEl || parentEl.closest("#adscope-root") || !parentEl.getClientRects().length) continue;
          let el: HTMLElement = parentEl;
          const m =
            (el.textContent || "").match(/Library ID:?\s*(\d{6,})/) ||
            (el.parentElement?.textContent || "").match(/Library ID:?\s*(\d{6,})/);
          if (!m) continue;
          const id = m[1];
          for (let i = 0; i < 6; i++) {
            const p: HTMLElement | null = el.parentElement;
            if (!p || p === document.body || /Started running|Total active time|Platforms/.test(p.textContent || "")) break;
            el = p;
          }
          if (el.dataset.adscopeId === id && el.nextElementSibling?.classList.contains("adscope-strip")) continue;
          el.dataset.adscopeId = id;
          if (el.nextElementSibling?.classList.contains("adscope-strip")) el.nextElementSibling.remove();

          const strip = document.createElement("div");
          strip.className = "adscope-strip";
          strip.style.cssText = "display:block;width:100%;max-width:100%;";
          const sr = strip.attachShadow({ mode: "open" });
          sr.innerHTML = `<style>${CARD_STRIP_CSS}</style><div id="c"></div>`;
          sr.addEventListener("click", (ev) => {
            const btn = (ev.target as HTMLElement).closest("[data-act]") as HTMLElement | null;
            if (!btn) return;
            ev.preventDefault();
            ev.stopPropagation();
            const ad = adsRef.current.get(id);
            if (!ad) return;
            if (btn.dataset.act === "save") void toggleSaveAd(ad);
            else if (btn.dataset.act === "dl") void downloadAdMedia(ad);
            else if (btn.dataset.act === "copy") void copyAdText(ad);
            else if (btn.dataset.act === "ai") {
              setAiTargetAd(ad);
              setTab("ai");
              setOpen(true);
            }
          });
          el.insertAdjacentElement("afterend", strip);
          strips.set(sr, id);
        }
      } else {
        document.querySelectorAll<HTMLAnchorElement>('a[href*="/creative/CR"]').forEach((link) => {
          if (link.closest("#adscope-root") || !link.getClientRects().length) return;
          const id = (link.getAttribute("href")?.match(/\/creative\/(CR\w+)/) || [])[1];
          if (!id) return;
          let card: HTMLElement = link;
          for (let i = 0; i < 8; i++) {
            const p = card.parentElement;
            if (!p || p === document.body || p.querySelectorAll('a[href*="/creative/CR"]').length > 1) break;
            card = p;
          }
          if (card.dataset.adscopeId === id && card.querySelector(":scope > .adscope-strip")) return;
          card.dataset.adscopeId = id;
          card.querySelector(":scope > .adscope-strip")?.remove();

          const strip = document.createElement("div");
          strip.className = "adscope-strip";
          strip.style.cssText = "display:block;width:100%;padding:0 6px 6px;";
          ["click", "mousedown", "pointerdown"].forEach((ev) =>
            strip.addEventListener(ev, (e) => e.stopPropagation()),
          );
          const sr = strip.attachShadow({ mode: "open" });
          sr.innerHTML = `<style>${CARD_STRIP_CSS}</style><div id="c"></div>`;
          sr.addEventListener("click", (ev) => {
            const btn = (ev.target as HTMLElement).closest("[data-act]") as HTMLElement | null;
            if (!btn) return;
            ev.preventDefault();
            ev.stopPropagation();
            const ad = adsRef.current.get(id);
            if (!ad) return;
            if (btn.dataset.act === "save") void toggleSaveAd(ad);
            else if (btn.dataset.act === "dl") void downloadAdMedia(ad);
            else if (btn.dataset.act === "copy") void copyAdText(ad);
            else if (btn.dataset.act === "ai") {
              setAiTargetAd(ad);
              setTab("ai");
              setOpen(true);
            }
          });
          if (card.tagName === "A") card.insertAdjacentElement("afterend", strip);
          else card.appendChild(strip);
          strips.set(sr, id);
        });
      }

      for (const [sr, id] of strips) {
        if (!sr.host.isConnected) strips.delete(sr);
        else renderStrip(sr, id);
      }
    };

    const obs = new MutationObserver(() => {
      setTimeout(decorateCards, 300);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    decorateCards();
    return () => obs.disconnect();
  }, [allAds.length, savedIds, source]);

  const handleLoadAll = async () => {
    if (scrollingRef.current) {
      scrollingRef.current = false;
      setScrolling(false);
      return;
    }
    scrollingRef.current = true;
    setScrolling(true);
    let lastCount = -1;
    let stale = 0;
    for (let i = 0; i < 60 && scrollingRef.current; i++) {
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => setTimeout(r, 2400 + Math.random() * 800));
      if (adsRef.current.size === lastCount) {
        if (++stale >= 4) break;
      } else {
        stale = 0;
        lastCount = adsRef.current.size;
      }
    }
    scrollingRef.current = false;
    setScrolling(false);
    showToast(`Loaded ${adsRef.current.size} ads`);
  };

  // 12-week launch histogram
  const weeks = useMemo(() => {
    const out = new Array(12).fill(0) as number[];
    const now = Date.now();
    const weekMs = 7 * 86_400_000;
    for (const ad of advAds) {
      if (!ad.start) continue;
      const idx = Math.floor((now - ad.start) / weekMs);
      if (idx >= 0 && idx < 12) out[11 - idx]++;
    }
    return out;
  }, [advAds]);
  const weekMax = Math.max(1, ...weeks);

  const winnersCount = advAds.filter((a) => a.badges.includes("winner")).length;
  const scalingCount = advAds.filter((a) => a.badges.includes("scaling")).length;
  const activeCount = advAds.filter((a) => a.active).length;

  return (
    <>
      <style>{PANEL_SHADOW_CSS}</style>

      <button type="button" className="fab" onClick={() => setOpen((p) => !p)}>
        <Radar size={16} color="#38bdf8" />
        <span>AdScope {allAds.length > 0 ? `• ${advAds.length} ads` : ""}</span>
      </button>

      {open && (
        <aside className="panel">
          <div className="hd">
            <div className="ttl">
              <Radar size={16} color="#0284c7" />
              <span>AdScope</span>
              <span className="pill">{source === "google" ? "Google" : "Meta"}</span>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn"
                onClick={() => void sendBg({ type: "ADSCOPE_OPEN_SWIPE" })}
              >
                Swipe File
              </button>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="sub">
            <div className="row">
              <select
                className="sel"
                value={selectedAdv}
                onChange={(e) => setSelectedAdv(e.target.value)}
              >
                {advertisers.map((adv) => (
                  <option key={adv.id} value={adv.id}>
                    {adv.name} ({adv.n})
                  </option>
                ))}
                {advertisers.length > 1 && (
                  <option value="__all">All Advertisers ({allAds.length})</option>
                )}
              </select>
              <button
                type="button"
                className={`btn ${scrolling ? "busy" : ""}`}
                onClick={() => void handleLoadAll()}
              >
                {scrolling ? `Stop (${allAds.length})` : "Load All"}
              </button>
            </div>

            <div className="row" style={{ flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const csv = buildAdsCsv(filteredAds);
                  downloadBlobText(
                    `adscope-${source}-${Date.now()}.csv`,
                    csv,
                    "text/csv;charset=utf-8",
                  );
                  showToast(`Exported ${filteredAds.length} ads CSV`);
                }}
              >
                <Download size={12} /> CSV
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  exportAdsToXlsx(filteredAds, `adscope-${source}-${Date.now()}.xlsx`);
                  showToast("Exported Excel (.xlsx)");
                }}
              >
                <FileSpreadsheet size={12} /> Excel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setAiTargetAd(null);
                  setTab("ai");
                }}
              >
                <Sparkles size={12} /> AI Brand Chat
              </button>
            </div>
          </div>

          <div className="tabs">
            <button type="button" className={tab === "overview" ? "on" : ""} onClick={() => setTab("overview")}>
              Overview
            </button>
            <button type="button" className={tab === "concepts" ? "on" : ""} onClick={() => setTab("concepts")}>
              Concepts ({concepts.length})
            </button>
            <button type="button" className={tab === "ads" ? "on" : ""} onClick={() => setTab("ads")}>
              Ads ({filteredAds.length})
            </button>
            <button type="button" className={tab === "ai" ? "on" : ""} onClick={() => setTab("ai")}>
              <MessageSquare size={12} /> AI Chat
            </button>
          </div>

          <div className="body">
            {allAds.length === 0 && tab !== "ai" ? (
              <div style={{ textAlign: "center", padding: 30, color: "#64748b" }}>
                <strong>Waiting for ads...</strong>
                <p>Search or scroll in {source === "google" ? "Google Ads Transparency" : "Meta Ad Library"}. Ads stream in automatically.</p>
              </div>
            ) : tab === "overview" ? (
              <>
                {visitDiff && !visitDiff.first && (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      background: "#faf5ff",
                      border: "1px solid #e9d5ff",
                      fontSize: 12,
                    }}
                  >
                    <strong>Since your last visit:</strong>{" "}
                    {visitDiff.newCount ?? 0} new ad(s), {visitDiff.stoppedCount ?? 0} stopped
                  </div>
                )}

                <div className="stats">
                  <div className="stat"><div className="sv">{advAds.length}</div><div className="sl">Found</div></div>
                  <div className="stat"><div className="sv">{activeCount}</div><div className="sl">Active</div></div>
                  <div className="stat g"><div className="sv">{winnersCount}</div><div className="sl">Winners</div><div className="sh">21d+ buy CTA</div></div>
                  <div className="stat b"><div className="sv">{scalingCount}</div><div className="sl">Scaling</div><div className="sh">3+ versions</div></div>
                </div>

                <div>
                  <strong style={{ fontSize: 12 }}>Launches per week (12w)</strong>
                  <div className="wbars">
                    {weeks.map((v, idx) => (
                      <div
                        key={idx}
                        className="wbar"
                        title={`Week -${11 - idx}: ${v} ads`}
                        style={{ height: `${Math.max(4, Math.round((v / weekMax) * 100))}%` }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <strong style={{ fontSize: 12 }}>Format Mix</strong>
                  <div className="bars">
                    {countByKey(advAds, (a) => a.format).map(([k, v]) => (
                      <div key={k} className="bar-row">
                        <span className="bar-lbl">{k}</span>
                        <div className="bar-track"><div className="bar-fill" style={{ width: `${(v / Math.max(1, advAds.length)) * 100}%` }} /></div>
                        <span className="bar-val">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <strong style={{ fontSize: 12 }}>Creative Angles</strong>
                  <div className="bars">
                    {countByKey(advAds, (a) => a.angles.filter((x) => x !== NO_ANGLE)).slice(0, 7).map(([k, v]) => (
                      <div key={k} className="bar-row">
                        <span className="bar-lbl">{k}</span>
                        <div className="bar-track"><div className="bar-fill" style={{ width: `${(v / Math.max(1, advAds.length)) * 100}%` }} /></div>
                        <span className="bar-val">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <strong style={{ fontSize: 12 }}>Offers & Likely Goals</strong>
                  <div className="bars">
                    {countByKey(advAds, (a) => (a.goal ? GOAL_DEFS[a.goal].label : "Other")).map(([k, v]) => (
                      <div key={k} className="bar-row">
                        <span className="bar-lbl">{k}</span>
                        <div className="bar-track"><div className="bar-fill" style={{ width: `${(v / Math.max(1, advAds.length)) * 100}%` }} /></div>
                        <span className="bar-val">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : tab === "concepts" ? (
              concepts.map((c) => (
                <div
                  key={c.key}
                  className="card"
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    setConceptKey(c.key);
                    setTab("ads");
                  }}
                >
                  <div className="thumb">
                    {c.rep.thumb ? <img src={c.rep.thumb} alt="" /> : null}
                  </div>
                  <div style={{ display: "grid", gap: 4, alignContent: "start" }}>
                    <strong>{c.size} ad(s) • {c.variants} variant(s) • Max {c.maxDays}d</strong>
                    <div style={{ fontSize: 12, color: "#475569" }}>{c.rep.hook || c.rep.title || "(no copy)"}</div>
                    <div>
                      {c.winner && <span className="bdg winner">Winner</span>}{" "}
                      <span style={{ fontSize: 11, color: "#64748b" }}>{c.angles.slice(0, 3).join(", ")}</span>
                    </div>
                  </div>
                </div>
              ))
            ) : tab === "ads" ? (
              <>
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <select className="sel" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
                    <option value="ALL">All status</option>
                    <option value="ACTIVE">Active only</option>
                    <option value="STOPPED">Stopped</option>
                  </select>
                  <select className="sel" value={formatFilter} onChange={(e) => setFormatFilter(e.target.value)}>
                    <option value="ALL">All formats</option>
                    <option value="Video">Video</option>
                    <option value="Image">Image</option>
                    <option value="Carousel">Carousel</option>
                    <option value="Text">Text</option>
                  </select>
                  <select className="sel" value={badgeFilter} onChange={(e) => setBadgeFilter(e.target.value)}>
                    <option value="ALL">All badges</option>
                    <option value="winner">Winners</option>
                    <option value="scaling">Scaling</option>
                    <option value="new">New</option>
                    <option value="killed">Killed fast</option>
                  </select>
                  <select className="sel" value={angleFilter} onChange={(e) => setAngleFilter(e.target.value)}>
                    <option value="ALL">All angles</option>
                    {ALL_ANGLES.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                  <select className="sel" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
                    <option value="days">Longest running</option>
                    <option value="newest">Newest</option>
                    <option value="versions">Most versions</option>
                  </select>
                  {conceptKey && (
                    <button type="button" className="btn" onClick={() => setConceptKey("")}>
                      Clear Concept Filter
                    </button>
                  )}
                </div>

                {filteredAds.slice(0, 80).map((ad) => (
                  <div key={ad.id} className="card">
                    <div className="thumb">
                      {ad.thumb ? <img src={ad.thumb} alt="" /> : null}
                    </div>
                    <div style={{ display: "grid", gap: 4, alignContent: "start" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                        <strong>{ad.days ? `${ad.days}d live` : ad.format}</strong>
                        <span>{ad.versions > 1 ? `${ad.versions} versions` : ad.cta}</span>
                      </div>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {ad.badges.map((b) => (
                          <span key={b} className={`bdg ${b}`}>{b}</span>
                        ))}
                      </div>
                      <div style={{ fontSize: 12, color: "#334155" }}>
                        {ad.hook || ad.title || "(no text)"}
                      </div>
                      <div className="row" style={{ flexWrap: "wrap", gap: 4 }}>
                        <button type="button" className="btn" onClick={() => void toggleSaveAd(ad)}>
                          {savedIds.has(ad.id) ? "Saved ✓" : "Save"}
                        </button>
                        <button type="button" className="btn" onClick={() => void downloadAdMedia(ad)}>
                          Download
                        </button>
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => {
                            setAiTargetAd(ad);
                            setTab("ai");
                          }}
                        >
                          AI Analyze
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </>
            ) : (
              <div style={{ height: "calc(100vh - 190px)" }}>
                <AdChatDrawer targetAd={aiTargetAd} brandAds={advAds} />
              </div>
            )}
          </div>
        </aside>
      )}

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </>
  );
};
