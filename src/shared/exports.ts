import * as XLSX from "xlsx";
import type { BoardsState, NormalizedAd, SavedAdRecord } from "./types.ts";

function csvCell(val: unknown): string {
  let s = String(val ?? "");
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

function formatDate(ms: number | null): string {
  return ms
    ? new Date(ms).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "";
}

export function buildAdsCsv(
  ads: Array<NormalizedAd | SavedAdRecord>,
  boardMap: Record<string, string> = {},
): string {
  const headers = [
    "Channel",
    "Brand",
    "Ad ID",
    "Ad Library URL",
    "Status",
    "Start Date",
    "Days Running",
    "Versions",
    "Format",
    "Likely Goal",
    "Badges",
    "Angles",
    "Hook",
    "Headline",
    "Ad Copy",
    "CTA",
    "Offers",
    "Landing Page",
    "Full URL",
    "UTM Campaign",
    "Platforms",
    "Boards",
    "Tags",
    "Notes",
    "Media URLs",
  ];

  const rows = ads.map((a) => {
    const saved = a as Partial<SavedAdRecord>;
    return [
      a.source === "google" ? "Google" : "Meta",
      a.pageName,
      a.id,
      a.libraryUrl,
      a.active ? (a.source === "google" ? "Running" : "Active") : "Stopped",
      formatDate(a.start),
      a.days ?? "",
      a.versions,
      a.format,
      a.goal,
      a.badges.join(", "),
      a.angles.join(", "),
      a.hook,
      a.title,
      a.body,
      a.cta,
      a.offers.join(", "),
      a.landing,
      a.link,
      a.utm?.campaign ?? "",
      a.platforms.join(", "),
      (saved.boards ?? []).map((id) => boardMap[id]).filter(Boolean).join(", "),
      (saved.tags ?? []).join(", "),
      saved.notes ?? "",
      a.media.map((m) => m.url).join(" | "),
    ]
      .map(csvCell)
      .join(",");
  });

  return "\ufeff" + [headers.map(csvCell).join(","), ...rows].join("\n");
}

export function downloadBlobText(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function exportAdsToXlsx(
  ads: Array<NormalizedAd | SavedAdRecord>,
  filename: string,
  boardMap: Record<string, string> = {},
): void {
  const rows = ads.map((a) => {
    const saved = a as Partial<SavedAdRecord>;
    return {
      Channel: a.source === "google" ? "Google" : "Meta",
      Brand: a.pageName,
      Status: a.active ? "Active" : "Stopped",
      DaysRunning: a.days ?? "",
      StartDate: formatDate(a.start),
      Format: a.format,
      Versions: a.versions,
      LikelyGoal: a.goal,
      Badges: a.badges.join(", "),
      Angles: a.angles.join(", "),
      Hook: a.hook,
      Headline: a.title,
      AdCopy: a.body,
      CTA: a.cta,
      Offers: a.offers.join(", "),
      LandingPage: a.landing,
      FullLink: a.link,
      UTMCampaign: a.utm?.campaign ?? "",
      Platforms: a.platforms.join(", "),
      Boards: (saved.boards ?? []).map((id) => boardMap[id]).filter(Boolean).join(", "),
      Tags: (saved.tags ?? []).join(", "),
      Notes: saved.notes ?? "",
      DriveLinks: (saved.driveFiles ?? []).join(" | "),
      MediaURLs: a.media.map((m) => m.url).join(" | "),
      AdLibraryURL: a.libraryUrl,
      AdID: a.id,
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "AdScope Swipe File");
  XLSX.writeFile(wb, filename);
}

export interface AdScopeJsonBackup {
  version: 1;
  exportedAt: string;
  boardsState: BoardsState;
  ads: SavedAdRecord[];
}

export function buildJsonBackup(ads: SavedAdRecord[], boardsState: BoardsState): string {
  const payload: AdScopeJsonBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    boardsState,
    ads,
  };
  return JSON.stringify(payload, null, 2);
}
