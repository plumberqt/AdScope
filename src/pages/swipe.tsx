import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Bot,
  Cloud,
  Download,
  FileSpreadsheet,
  FolderPlus,
  LayoutGrid,
  List,
  Plus,
  Radar,
  Settings,
  Sparkles,
  Table,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AdChatDrawer } from "../components/AdChatDrawer.tsx";
import { ProvidersPanel } from "../components/ProvidersPanel.tsx";
import {
  buildAdsCsv,
  buildJsonBackup,
  downloadBlobText,
  exportAdsToXlsx,
  type AdScopeJsonBackup,
} from "../shared/exports.ts";
import { MediaVault } from "../shared/media-vault.ts";
import { DEFAULT_SETTINGS } from "../shared/presets.ts";
import {
  getAllSavedAds,
  getBoardsState,
  putSavedAd,
  removeSavedAds,
  saveBoardsState,
} from "../shared/storage.ts";
import type {
  AdScopeSettings,
  BoardsState,
  GoogleSyncStatus,
  SavedAdRecord,
} from "../shared/types.ts";

function sendBg<T>(msg: unknown): Promise<T> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message } as T);
      else resolve(res as T);
    });
  });
}

const SwipeStudioApp: React.FC = () => {
  const [ads, setAds] = useState<SavedAdRecord[]>([]);
  const [boards, setBoards] = useState<BoardsState>({ boards: [], folders: [] });
  const [settings, setSettings] = useState<AdScopeSettings>(DEFAULT_SETTINGS);
  const [googleStatus, setGoogleStatus] = useState<GoogleSyncStatus>({
    configured: false,
    signedIn: false,
    email: "",
    sheetUrl: "",
    folderUrl: "",
  });

  const [activeView, setActiveView] = useState<"all" | "unsorted" | string>("all");
  const [displayMode, setDisplayMode] = useState<"cards" | "gallery" | "list" | "table">("cards");
  const [query, setQuery] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [formatFilter, setFormatFilter] = useState("");
  const [badgeFilter, setBadgeFilter] = useState("");
  const [sortBy, setSortBy] = useState<"saved" | "days" | "newest" | "brand">("saved");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [detailAd, setDetailAd] = useState<SavedAdRecord | null>(null);
  const [aiAd, setAiAd] = useState<SavedAdRecord | null>(null);
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const toast = (m: string) => {
    setToastMsg(m);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const reloadAll = async () => {
    const [savedAds, bState, stRes, gRes] = await Promise.all([
      getAllSavedAds(),
      getBoardsState(),
      sendBg<{ ok: boolean; settings?: AdScopeSettings }>({ type: "ADSCOPE_GET_SETTINGS" }),
      sendBg<GoogleSyncStatus & { ok: boolean }>({ type: "ADSCOPE_G_STATUS" }),
    ]);
    setAds(savedAds);
    setBoards(bState);
    if (stRes?.ok && stRes.settings) setSettings(stRes.settings);
    if (gRes?.ok) setGoogleStatus(gRes);
  };

  useEffect(() => {
    void reloadAll();
  }, []);

  useEffect(() => {
    setVideoUrl(null);
    if (!detailAd) return;
    void (async () => {
      const media = await MediaVault.all(detailAd.id, detailAd.media.length || 1);
      const vid = media.find((m) => m.type === "video");
      if (vid?.blob) setVideoUrl(URL.createObjectURL(vid.blob));
      else {
        const remoteVid = detailAd.media.find((m) => m.type === "video");
        if (remoteVid) setVideoUrl(remoteVid.url);
      }
    })();
  }, [detailAd?.id]);

  const boardMap = useMemo(
    () => Object.fromEntries(boards.boards.map((b) => [b.id, b.name])),
    [boards],
  );

  const viewAds = useMemo(() => {
    if (activeView === "all") return ads;
    if (activeView === "unsorted") return ads.filter((a) => !(a.boards && a.boards.length));
    return ads.filter((a) => (a.boards || []).includes(activeView));
  }, [ads, activeView]);

  const visibleAds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return viewAds
      .filter((a) => {
        if (brandFilter && a.pageName !== brandFilter) return false;
        if (formatFilter && a.format !== formatFilter) return false;
        if (badgeFilter && !a.badges.includes(badgeFilter as SavedAdRecord["badges"][number])) return false;
        if (q) {
          const hay = [a.pageName, a.hook, a.body, a.title, a.cta, a.notes, ...(a.tags || [])]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "days") return (b.days ?? 0) - (a.days ?? 0);
        if (sortBy === "newest") return (b.start ?? 0) - (a.start ?? 0);
        if (sortBy === "brand") return a.pageName.localeCompare(b.pageName);
        return (b.savedAt ?? 0) - (a.savedAt ?? 0);
      });
  }, [viewAds, query, brandFilter, formatFilter, badgeFilter, sortBy]);

  const updateSettings = async (next: AdScopeSettings) => {
    setSettings(next);
    const res = await sendBg<{ ok: boolean; settings?: AdScopeSettings }>({
      type: "ADSCOPE_SAVE_SETTINGS",
      settings: next,
    });
    if (res?.ok && res.settings) setSettings(res.settings);
    const g = await sendBg<GoogleSyncStatus & { ok: boolean }>({ type: "ADSCOPE_G_STATUS" });
    if (g?.ok) setGoogleStatus(g);
  };

  const createBoard = async () => {
    const name = prompt("New Board name:");
    if (!name?.trim()) return;
    const res = await sendBg<{ ok: boolean; state?: BoardsState }>({
      type: "ADSCOPE_BOARD_OP",
      op: "createBoard",
      name: name.trim(),
    });
    if (res?.ok && res.state) setBoards(res.state);
  };

  const createFolder = async () => {
    const name = prompt("New Folder name:");
    if (!name?.trim()) return;
    const res = await sendBg<{ ok: boolean; state?: BoardsState }>({
      type: "ADSCOPE_BOARD_OP",
      op: "createFolder",
      name: name.trim(),
    });
    if (res?.ok && res.state) setBoards(res.state);
  };

  const assignSelectedToBoard = async (boardId: string) => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const res = await sendBg<{ ok: boolean; state?: BoardsState }>({
      type: "ADSCOPE_BOARD_OP",
      op: "adBoards",
      ids,
      add: [boardId],
      remove: [],
    });
    if (res?.ok) {
      await reloadAll();
      toast(`Added ${ids.length} ad(s) to ${boardMap[boardId]}`);
    }
  };

  const deleteSelected = async () => {
    const ids = [...selectedIds];
    if (!ids.length || !confirm(`Delete ${ids.length} saved ad(s)?`)) return;
    await removeSavedAds(ids);
    for (const id of ids) await MediaVault.remove(id);
    setSelectedIds(new Set());
    await reloadAll();
    toast(`Deleted ${ids.length} ad(s)`);
  };

  const handleJsonRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as AdScopeJsonBackup;
      if (!Array.isArray(parsed.ads)) throw new Error("Invalid backup JSON.");
      for (const ad of parsed.ads) await putSavedAd(ad);
      if (parsed.boardsState) {
        const mergedBoards: BoardsState = {
          boards: [
            ...boards.boards,
            ...parsed.boardsState.boards.filter(
              (b) => !boards.boards.some((eb) => eb.id === b.id),
            ),
          ],
          folders: [
            ...boards.folders,
            ...parsed.boardsState.folders.filter(
              (f) => !boards.folders.some((ef) => ef.id === f.id),
            ),
          ],
        };
        await saveBoardsState(mergedBoards);
      }
      await reloadAll();
      toast(`Restored ${parsed.ads.length} ad(s) locally`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to import JSON backup");
    }
  };

  const brands = useMemo(() => [...new Set(ads.map((a) => a.pageName))].sort(), [ads]);

  return (
    <div style={{ display: "grid", gridTemplateRows: "54px 1fr", minHeight: "100vh" }}>
      {/* Top Bar */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 18px",
          background: "#fff",
          borderBottom: "1px solid #e2e8f0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 16 }}>
          <Radar size={18} color="#0284c7" />
          <span>AdScope</span>
          <span style={{ color: "#94a3b8", fontWeight: 400 }}>· Swipe File & AI Studio</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {googleStatus.signedIn && googleStatus.sheetUrl && (
            <a
              href={googleStatus.sheetUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: "5px 10px",
                borderRadius: 999,
                background: "#ecfdf5",
                color: "#059669",
                fontSize: 12,
                fontWeight: 700,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <Cloud size={13} /> Google Sheet Connected
            </a>
          )}
          <button
            type="button"
            onClick={() => {
              setAiAd(null);
              setShowAiDrawer(true);
            }}
            style={{
              height: 32,
              padding: "0 11px",
              borderRadius: 8,
              border: 0,
              background: "#0f172a",
              color: "#fff",
              fontWeight: 700,
              fontSize: 12,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
            }}
          >
            <Sparkles size={13} /> AI Studio Chat
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            style={{
              height: 32,
              padding: "0 10px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: "#fff",
              fontWeight: 600,
              fontSize: 12,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
            }}
          >
            <Settings size={13} /> Settings (Sheets & AI)
          </button>
        </div>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "230px minmax(0, 1fr)" }}>
        {/* Left Sidebar */}
        <aside style={{ background: "#fff", borderRight: "1px solid #e2e8f0", padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            type="button"
            onClick={() => setActiveView("all")}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 8,
              border: 0,
              background: activeView === "all" ? "#e0f2fe" : "transparent",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            All Saved Ads ({ads.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveView("unsorted")}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 8,
              border: 0,
              background: activeView === "unsorted" ? "#e0f2fe" : "transparent",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Unsorted ({ads.filter((a) => !a.boards?.length).length})
          </button>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 11, fontWeight: 700, color: "#64748b" }}>
            <span>BOARDS</span>
            <div style={{ display: "flex", gap: 4 }}>
              <button type="button" title="New Folder" onClick={() => void createFolder()}><FolderPlus size={12} /></button>
              <button type="button" title="New Board" onClick={() => void createBoard()}><Plus size={12} /></button>
            </div>
          </div>

          {boards.boards.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setActiveView(b.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                e.preventDefault();
                const dragged = (e.dataTransfer.getData("text/plain") || "").split(",").filter(Boolean);
                if (!dragged.length) return;
                await sendBg({ type: "ADSCOPE_BOARD_OP", op: "adBoards", ids: dragged, add: [b.id], remove: [] });
                await reloadAll();
                toast(`Added ${dragged.length} ad(s) to ${b.name}`);
              }}
              style={{
                textAlign: "left",
                padding: "7px 10px",
                borderRadius: 8,
                border: 0,
                background: activeView === b.id ? "#e0f2fe" : "transparent",
                cursor: "pointer",
                fontSize: 12.5,
              }}
            >
              {b.name} ({ads.filter((a) => (a.boards || []).includes(b.id)).length})
            </button>
          ))}
        </aside>

        {/* Main Workspace */}
        <main style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search copy, hooks, tags..."
                style={{ height: 34, width: 220, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 10px" }}
              />
              <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} style={{ height: 34, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px" }}>
                <option value="">All Brands</option>
                {brands.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
              <select value={formatFilter} onChange={(e) => setFormatFilter(e.target.value)} style={{ height: 34, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px" }}>
                <option value="">All Formats</option>
                <option value="Video">Video</option>
                <option value="Image">Image</option>
                <option value="Carousel">Carousel</option>
                <option value="Text">Text</option>
              </select>
              <select value={badgeFilter} onChange={(e) => setBadgeFilter(e.target.value)} style={{ height: 34, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px" }}>
                <option value="">Any Badge</option>
                <option value="winner">Winners</option>
                <option value="scaling">Scaling</option>
                <option value="new">New</option>
                <option value="killed">Killed fast</option>
              </select>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} style={{ height: 34, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px" }}>
                <option value="saved">Recently saved</option>
                <option value="days">Longest running</option>
                <option value="newest">Newest</option>
                <option value="brand">Brand A–Z</option>
              </select>
            </div>

            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <button
                type="button"
                onClick={() => exportAdsToXlsx(visibleAds, `adscope-swipe-${Date.now()}.xlsx`, boardMap)}
                style={{ height: 32, padding: "0 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                <FileSpreadsheet size={13} /> Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadBlobText(
                    `adscope-swipe-${Date.now()}.csv`,
                    buildAdsCsv(visibleAds, boardMap),
                    "text/csv;charset=utf-8",
                  );
                }}
                style={{ height: 32, padding: "0 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                <Download size={13} /> CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadBlobText(
                    `adscope-backup-${Date.now()}.json`,
                    buildJsonBackup(ads, boards),
                    "application/json",
                  )
                }
                style={{ height: 32, padding: "0 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 12, cursor: "pointer" }}
              >
                JSON Backup
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{ height: 32, padding: "0 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                <Upload size={13} /> Restore
              </button>
              <input ref={fileInputRef} type="file" accept=".json" style={{ display: "none" }} onChange={handleJsonRestore} />

              <div style={{ display: "flex", border: "1px solid #cbd5e1", borderRadius: 8, overflow: "hidden" }}>
                {(
                  [
                    ["cards", LayoutGrid],
                    ["gallery", LayoutGrid],
                    ["list", List],
                    ["table", Table],
                  ] as const
                ).map(([m, IconComp]) => (
                  <button
                    key={m}
                    type="button"
                    title={m}
                    onClick={() => setDisplayMode(m)}
                    style={{
                      height: 30,
                      width: 30,
                      border: 0,
                      background: displayMode === m ? "#0f172a" : "#fff",
                      color: displayMode === m ? "#fff" : "#334155",
                      cursor: "pointer",
                    }}
                  >
                    <IconComp size={13} />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {selectedIds.size > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "#0f172a", color: "#fff", borderRadius: 10 }}>
              <strong>{selectedIds.size} selected</strong>
              {boards.boards.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) void assignSelectedToBoard(e.target.value);
                  }}
                  style={{ height: 28, borderRadius: 6 }}
                >
                  <option value="">Add to board...</option>
                  {boards.boards.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              )}
              <button type="button" onClick={() => void deleteSelected()} style={{ marginLeft: "auto", background: "#e11d48", color: "#fff", border: 0, borderRadius: 6, padding: "4px 10px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Trash2 size={12} /> Delete
              </button>
            </div>
          )}

          {visibleAds.length === 0 ? (
            <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 40, textAlign: "center", color: "#64748b" }}>
              <h3>No saved ads here yet</h3>
              <p>Open Meta Ad Library or Google Ads Transparency and click <b>Save</b> on any ad strip.</p>
            </div>
          ) : displayMode === "table" ? (
            <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ background: "#f8fafc", textAlign: "left" }}>
                    <th style={{ padding: 8 }}>Sel</th>
                    <th style={{ padding: 8 }}>Brand</th>
                    <th style={{ padding: 8 }}>Days</th>
                    <th style={{ padding: 8 }}>Format</th>
                    <th style={{ padding: 8 }}>Hook</th>
                    <th style={{ padding: 8 }}>CTA</th>
                    <th style={{ padding: 8 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleAds.map((ad) => (
                    <tr key={ad.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                      <td style={{ padding: 8 }}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(ad.id)}
                          onChange={(e) => {
                            const next = new Set(selectedIds);
                            if (e.target.checked) next.add(ad.id);
                            else next.delete(ad.id);
                            setSelectedIds(next);
                          }}
                        />
                      </td>
                      <td style={{ padding: 8, fontWeight: 700 }}>{ad.pageName}</td>
                      <td style={{ padding: 8 }}>{ad.days ?? "-"}d</td>
                      <td style={{ padding: 8 }}>{ad.format}</td>
                      <td style={{ padding: 8 }}>{ad.hook.slice(0, 90)}</td>
                      <td style={{ padding: 8 }}>{ad.cta || "-"}</td>
                      <td style={{ padding: 8 }}>
                        <button type="button" onClick={() => setDetailAd(ad)}>Open</button>{" "}
                        <button type="button" onClick={() => { setAiAd(ad); setShowAiDrawer(true); }}>AI</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  displayMode === "list"
                    ? "1fr"
                    : displayMode === "gallery"
                      ? "repeat(auto-fill, minmax(210px, 1fr))"
                      : "repeat(auto-fill, minmax(290px, 1fr))",
                gap: 12,
              }}
            >
              {visibleAds.map((ad) => (
                <article
                  key={ad.id}
                  draggable
                  onDragStart={(e) => {
                    const ids = selectedIds.has(ad.id) ? [...selectedIds] : [ad.id];
                    e.dataTransfer.setData("text/plain", ids.join(","));
                  }}
                  style={{
                    background: "#fff",
                    border: selectedIds.has(ad.id) ? "2px solid #0284c7" : "1px solid #e2e8f0",
                    borderRadius: 12,
                    padding: 10,
                    display: "grid",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(ad.id)}
                        onChange={(e) => {
                          const next = new Set(selectedIds);
                          if (e.target.checked) next.add(ad.id);
                          else next.delete(ad.id);
                          setSelectedIds(next);
                        }}
                      />
                      {ad.pageName}
                    </label>
                    <span style={{ fontSize: 11, color: "#64748b" }}>
                      {ad.source.toUpperCase()} · {ad.days ?? "-"}d
                    </span>
                  </div>

                  {ad.thumbData || ad.thumb ? (
                    <img
                      src={ad.thumbData || ad.thumb}
                      alt=""
                      onClick={() => setDetailAd(ad)}
                      style={{ width: "100%", height: 180, objectFit: "cover", borderRadius: 8, cursor: "pointer", background: "#f1f5f9" }}
                    />
                  ) : null}

                  <div style={{ fontSize: 12.5, color: "#334155" }}>{ad.hook || ad.title || "(no copy)"}</div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button type="button" onClick={() => setDetailAd(ad)}>Details</button>
                    <button
                      type="button"
                      onClick={() => {
                        setAiAd(ad);
                        setShowAiDrawer(true);
                      }}
                      style={{ background: "#0f172a", color: "#fff", border: 0, borderRadius: 6, padding: "4px 8px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      <Bot size={12} /> AI Vision Chat
                    </button>
                    {googleStatus.signedIn && (
                      <button
                        type="button"
                        onClick={() =>
                          void sendBg<{ ok: boolean; error?: string }>({
                            type: "ADSCOPE_SYNC_AD",
                            id: ad.id,
                          }).then((r) => toast(r.ok ? "Synced to Google Sheets" : r.error || "Sync failed"))
                        }
                      >
                        {ad.synced ? "Synced ✓" : "Sync Sheet"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Ad Detail Modal */}
      {detailAd && (
        <div
          onClick={() => setDetailAd(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.7)",
            display: "grid",
            placeItems: "center",
            padding: 20,
            zIndex: 50,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              borderRadius: 14,
              width: "min(960px, 100%)",
              maxHeight: "88vh",
              overflow: "auto",
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 16,
              padding: 18,
            }}
          >
            <div>
              {videoUrl ? (
                <video src={videoUrl} controls style={{ width: "100%", borderRadius: 10, maxHeight: 420 }} />
              ) : (
                <img src={detailAd.thumbData || detailAd.thumb} alt="" style={{ width: "100%", borderRadius: 10 }} />
              )}
              {(detailAd.frames ?? []).length > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 10 }}>
                  {detailAd.frames!.map((f) => (
                    <div key={f.t} style={{ fontSize: 11, textAlign: "center" }}>
                      <img src={f.src} alt="" style={{ width: "100%", borderRadius: 6 }} />
                      <span>{f.t}s Hook</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: 16 }}>{detailAd.pageName}</strong>
                <button type="button" onClick={() => setDetailAd(null)}><X size={16} /></button>
              </div>
              <div style={{ fontSize: 12.5, color: "#475569", whiteSpace: "pre-wrap" }}>{detailAd.body || detailAd.title}</div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>
                Notes
                <textarea
                  defaultValue={detailAd.notes}
                  onBlur={(e) =>
                    void sendBg({
                      type: "ADSCOPE_PATCH_AD",
                      id: detailAd.id,
                      patch: { notes: e.target.value },
                    })
                  }
                  style={{ width: "100%", height: 70, marginTop: 4, padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setAiAd(detailAd);
                  setShowAiDrawer(true);
                  setDetailAd(null);
                }}
                style={{ height: 36, borderRadius: 8, border: 0, background: "#0284c7", color: "#fff", fontWeight: 700, cursor: "pointer" }}
              >
                Analyze Text + Hook Frames with AI
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI Chat & Vision Drawer */}
      {showAiDrawer && (
        <div
          style={{
            position: "fixed",
            right: 16,
            bottom: 16,
            width: 440,
            height: 600,
            maxWidth: "calc(100vw - 32px)",
            maxHeight: "calc(100vh - 32px)",
            zIndex: 60,
            boxShadow: "0 20px 55px rgba(2,6,23,0.45)",
          }}
        >
          <AdChatDrawer
            targetAd={aiAd}
            brandAds={visibleAds}
            onClose={() => setShowAiDrawer(false)}
          />
        </div>
      )}

      {/* Settings Modal (Google Sheets BYO Client ID + Multi-Provider BYOK AI) */}
      {showSettings && (
        <div
          onClick={() => setShowSettings(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.65)",
            display: "grid",
            placeItems: "center",
            padding: 20,
            zIndex: 70,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              borderRadius: 14,
              width: "min(680px, 100%)",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: 18,
              display: "grid",
              gap: 16,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 16 }}>AdScope Settings</strong>
              <button type="button" onClick={() => setShowSettings(false)}><X size={16} /></button>
            </div>

            {/* Google Sheets + Drive Backup Section */}
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 12, display: "grid", gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Optional Google Sheets + Drive Auto-Backup</strong>
              <div style={{ fontSize: 11.5, color: "#64748b" }}>
                Paste your Google OAuth Client ID (Redirect URI: <code>{chrome.identity?.getRedirectURL?.() || "chromiumapp.org"}</code>). Or use Excel (.xlsx) / JSON export above with zero setup.
              </div>
              <input
                value={settings.googleClientId}
                placeholder="xxxx.apps.googleusercontent.com"
                onChange={(e) => void updateSettings({ ...settings, googleClientId: e.target.value })}
                style={{ height: 32, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px" }}
              />
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {!googleStatus.signedIn ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await sendBg<GoogleSyncStatus & { ok: boolean; error?: string }>({
                        type: "ADSCOPE_G_SIGN_IN",
                      });
                      if (r?.ok) {
                        setGoogleStatus(r);
                        toast("Signed in to Google Sheets & Drive");
                      } else {
                        toast(r?.error || "Google sign-in failed");
                      }
                    }}
                    style={{ height: 32, padding: "0 12px", borderRadius: 8, border: 0, background: "#0284c7", color: "#fff", fontWeight: 700, cursor: "pointer" }}
                  >
                    Sign in with Google
                  </button>
                ) : (
                  <>
                    <span style={{ fontSize: 12, color: "#059669", fontWeight: 700 }}>
                      Signed in as {googleStatus.email}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await sendBg<GoogleSyncStatus & { ok: boolean }>({
                          type: "ADSCOPE_G_SIGN_OUT",
                        });
                        if (r?.ok) setGoogleStatus(r);
                      }}
                    >
                      Sign out
                    </button>
                  </>
                )}
              </div>
            </div>

            <ProvidersPanel
              settings={settings}
              onChange={updateSettings}
              onClearCooldowns={async () => {
                const res = await sendBg<{ ok: boolean; settings?: AdScopeSettings }>({
                  type: "ADSCOPE_CLEAR_COOLDOWNS",
                });
                if (res?.ok && res.settings) setSettings(res.settings);
              }}
            />
          </div>
        </div>
      )}

      {toastMsg && (
        <div
          style={{
            position: "fixed",
            left: "50%",
            bottom: 20,
            transform: "translateX(-50%)",
            background: "#0f172a",
            color: "#fff",
            padding: "8px 14px",
            borderRadius: 8,
            fontSize: 12,
            zIndex: 80,
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};

createRoot(document.getElementById("app")!).render(<SwipeStudioApp />);
