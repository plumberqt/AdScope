import { MediaVault } from "../shared/media-vault.ts";
import { getBoardsState, getSettings } from "../shared/storage.ts";
import type { BoardItem, GoogleSyncStatus, SavedAdRecord } from "../shared/types.ts";

const SCOPES = ["https://www.googleapis.com/auth/drive.file", "openid", "email"];
const SHEET_TAB = "Swipe File";
const SCHEMA = 1;

const COLS: Array<[string, number]> = [
  ["Saved on", 120],
  ["Channel", 80],
  ["Brand", 160],
  ["Status", 80],
  ["Days running", 100],
  ["Start date", 100],
  ["Format", 90],
  ["Versions", 80],
  ["Badges", 130],
  ["Angles", 170],
  ["Hook", 280],
  ["Headline", 220],
  ["Ad copy", 300],
  ["CTA", 110],
  ["Offers", 180],
  ["Landing page", 110],
  ["UTM campaign", 170],
  ["Platforms", 120],
  ["Boards", 170],
  ["Tags", 140],
  ["Notes", 220],
  ["Videos and images", 190],
  ["Ad", 80],
  ["Brand's Ad Library", 140],
  ["Saved by", 190],
  ["Ad ID", 150],
];

const COL_IDX = Object.fromEntries(COLS.map((c, i) => [c[0], i]));
const colLetter = (idx: number) => String.fromCharCode(65 + idx);
const BADGE_LABEL: Record<string, string> = {
  winner: "Winner",
  scaling: "Scaling",
  new: "New",
  killed: "Killed fast",
};

interface StoredGoogleState {
  email?: string;
  token?: string;
  exp?: number;
  sheetId?: string;
  sheetUrl?: string;
  tabId?: number;
  schema?: number;
  folderId?: string;
  brandFolders?: Record<string, string>;
  boardsRoot?: string;
  boardFolders?: Record<string, string>;
}

let gLock = Promise.resolve();
async function getG(): Promise<StoredGoogleState | null> {
  return ((await chrome.storage.local.get("google")).google as StoredGoogleState) || null;
}
function setG(patch: Partial<StoredGoogleState>): Promise<StoredGoogleState> {
  const next = gLock.then(async () => {
    const merged = { ...(await getG()), ...patch };
    await chrome.storage.local.set({ google: merged });
    return merged;
  });
  gLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function authFlow(interactive: boolean, hint?: string) {
  const settings = await getSettings();
  const clientId = settings.googleClientId.trim();
  if (!clientId) {
    throw new Error(
      "Google OAuth Client ID is not configured yet. Add your Google Cloud Web/Chrome Client ID in Swipe File -> Settings, or use built-in Excel (.xlsx) / CSV export.",
    );
  }
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "token",
    redirect_uri: chrome.identity.getRedirectURL(),
    scope: SCOPES.join(" "),
    include_granted_scopes: "true",
    prompt: interactive ? "select_account" : "none",
  });
  if (hint) params.set("login_hint", hint);
  const backUrl = await chrome.identity.launchWebAuthFlow({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
    interactive,
  });
  if (!backUrl) throw new Error("Google sign-in was cancelled.");
  const hash = new URLSearchParams(new URL(backUrl).hash.slice(1));
  if (hash.get("error")) throw new Error(hash.get("error")!);
  if (!(hash.get("scope") || "").includes("drive.file")) {
    throw new Error("Please allow Drive file access (drive.file scope) so AdScope can create its backup sheet.");
  }
  return {
    token: hash.get("access_token") || "",
    exp: Date.now() + ((Number(hash.get("expires_in")) || 3600) - 120) * 1000,
  };
}

async function getToken(): Promise<string> {
  const g = await getG();
  if (!g?.email) throw new Error("Not signed in to Google.");
  if (g.token && (g.exp ?? 0) > Date.now()) return g.token;
  const fresh = await authFlow(false, g.email);
  await setG(fresh);
  return fresh.token;
}

async function gApi<T = Record<string, unknown>>(
  method: string,
  url: string,
  body?: unknown,
  extra: { raw?: boolean; headers?: Record<string, string> } = {},
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getToken();
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(extra.headers ?? {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && attempt === 0) {
      await setG({ token: "", exp: 0 });
      continue;
    }
    if (extra.raw) return res as unknown as T;
    const txt = await res.text();
    const parsed = txt ? (JSON.parse(txt) as T & { error?: { message?: string } }) : ({} as T);
    if (!res.ok) {
      const err = new Error(
        (parsed as { error?: { message?: string } }).error?.message || `Google API error ${res.status}`,
      ) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return parsed;
  }
  throw new Error("Google API failed after retry.");
}

export async function getGoogleStatus(): Promise<GoogleSyncStatus & { ok: true }> {
  const [g, st] = await Promise.all([getG(), getSettings()]);
  return {
    ok: true,
    configured: Boolean(st.googleClientId.trim()),
    signedIn: Boolean(g?.email),
    email: g?.email || "",
    sheetUrl: g?.sheetUrl || "",
    folderUrl: g?.folderId ? `https://drive.google.com/drive/folders/${g.folderId}` : "",
  };
}

export async function signInGoogle() {
  const auth = await authFlow(true);
  const info = (await (
    await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${auth.token}` },
    })
  ).json()) as { email?: string };
  await setG({ ...auth, email: info.email || "" });
  await ensureSwipeSheet();
  return getGoogleStatus();
}

export async function signOutGoogle() {
  const g = await getG();
  if (g?.token) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(g.token)}`, {
        method: "POST",
      });
    } catch {
      // ignore
    }
  }
  if (g?.email) {
    await chrome.storage.local.set({
      [`googleFiles:${g.email}`]: {
        sheetId: g.sheetId,
        sheetUrl: g.sheetUrl,
        tabId: g.tabId,
        schema: g.schema,
        folderId: g.folderId,
        brandFolders: g.brandFolders,
        boardsRoot: g.boardsRoot,
        boardFolders: g.boardFolders,
      },
    });
  }
  await chrome.storage.local.remove("google");
  return getGoogleStatus();
}

async function isDriveFileAlive(id?: string): Promise<boolean> {
  if (!id) return false;
  try {
    const f = await gApi<{ id: string; trashed?: boolean }>(
      "GET",
      `https://www.googleapis.com/drive/v3/files/${id}?fields=id,trashed`,
    );
    return !f.trashed;
  } catch (err) {
    const s = (err as { status?: number }).status;
    if (s === 404 || s === 403) return false;
    throw err;
  }
}

async function formatSwipeTab(sheetId: string, tabId: number) {
  const header = COLS.map(([h]) => ({
    userEnteredValue: { stringValue: h },
    userEnteredFormat: {
      backgroundColor: { red: 0.08, green: 0.09, blue: 0.11 },
      textFormat: { bold: true, fontSize: 10, foregroundColor: { red: 1, green: 1, blue: 1 } },
      verticalAlignment: "MIDDLE",
      wrapStrategy: "CLIP",
      padding: { left: 6, right: 6, top: 4, bottom: 4 },
    },
  }));
  await gApi("POST", `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`, {
    requests: [
      {
        updateCells: {
          start: { sheetId: tabId, rowIndex: 0, columnIndex: 0 },
          rows: [{ values: header }],
          fields: "userEnteredValue,userEnteredFormat",
        },
      },
      {
        updateSheetProperties: {
          properties: {
            sheetId: tabId,
            gridProperties: { frozenRowCount: 1, frozenColumnCount: COL_IDX.Brand + 1 },
          },
          fields: "gridProperties(frozenRowCount,frozenColumnCount)",
        },
      },
      ...COLS.map(([, width], i) => ({
        updateDimensionProperties: {
          range: { sheetId: tabId, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 },
          properties: { pixelSize: width },
          fields: "pixelSize",
        },
      })),
    ],
  });
}

export async function ensureSwipeSheet(): Promise<StoredGoogleState> {
  let g = (await getG()) ?? {};
  if (!g.sheetId && g.email) {
    const prev = (await chrome.storage.local.get(`googleFiles:${g.email}`))[`googleFiles:${g.email}`] as
      | StoredGoogleState
      | undefined;
    if (prev) g = await setG(prev);
  }
  if (!(await isDriveFileAlive(g.sheetId))) {
    const created = await gApi<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      sheets: Array<{ properties: { sheetId: number } }>;
    }>("POST", "https://sheets.googleapis.com/v4/spreadsheets", {
      properties: { title: "AdScope Swipe File" },
      sheets: [{ properties: { title: SHEET_TAB } }],
    });
    const tabId = created.sheets[0].properties.sheetId;
    await formatSwipeTab(created.spreadsheetId, tabId);
    g = await setG({
      sheetId: created.spreadsheetId,
      sheetUrl: created.spreadsheetUrl,
      tabId,
      schema: SCHEMA,
      brandFolders: {},
    });
  }
  if (!(await isDriveFileAlive(g.folderId))) {
    const folder = await gApi<{ id: string }>(
      "POST",
      "https://www.googleapis.com/drive/v3/files?fields=id",
      { name: "AdScope Swipe File", mimeType: "application/vnd.google-apps.folder" },
    );
    g = await setG({ folderId: folder.id, brandFolders: {} });
  }
  return g;
}

const fmtDate = (ms?: number | null) =>
  ms
    ? new Date(ms).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "";

function buildSheetRow(rec: SavedAdRecord, email: string, boardMap: Record<string, string>) {
  const baseCell = { wrapStrategy: "CLIP", verticalAlignment: "TOP", textFormat: { fontSize: 10 } };
  const cText = (v: unknown) => ({ userEnteredValue: { stringValue: String(v ?? "") }, userEnteredFormat: baseCell });
  const cNum = (v: number | null) =>
    v == null
      ? cText("")
      : { userEnteredValue: { numberValue: v }, userEnteredFormat: baseCell };

  const row: unknown[] = [];
  row[COL_IDX["Saved on"]] = cText(fmtDate(rec.savedAt));
  row[COL_IDX.Channel] = cText(rec.source === "google" ? "Google" : "Meta");
  row[COL_IDX.Brand] = cText(rec.pageName);
  row[COL_IDX.Status] = cText(rec.active ? "Active" : "Stopped");
  row[COL_IDX["Days running"]] = cNum(rec.days);
  row[COL_IDX["Start date"]] = cText(fmtDate(rec.start));
  row[COL_IDX.Format] = cText(rec.format);
  row[COL_IDX.Versions] = cNum(rec.versions || 1);
  row[COL_IDX.Badges] = cText((rec.badges || []).map((b) => BADGE_LABEL[b] || b).join(", "));
  row[COL_IDX.Angles] = cText((rec.angles || []).join(", "));
  row[COL_IDX.Hook] = cText(rec.hook);
  row[COL_IDX.Headline] = cText(rec.title);
  row[COL_IDX["Ad copy"]] = cText(rec.body);
  row[COL_IDX.CTA] = cText(rec.cta);
  row[COL_IDX.Offers] = cText((rec.offers || []).join(", "));
  row[COL_IDX["Landing page"]] = cText(rec.link || rec.landing);
  row[COL_IDX["UTM campaign"]] = cText(rec.utm?.campaign || "");
  row[COL_IDX.Platforms] = cText((rec.platforms || []).join(", "));
  row[COL_IDX.Boards] = cText((rec.boards || []).map((id) => boardMap[id]).filter(Boolean).join(", "));
  row[COL_IDX.Tags] = cText((rec.tags || []).join(", "));
  row[COL_IDX.Notes] = cText(rec.notes || "");
  row[COL_IDX["Videos and images"]] = cText((rec.driveFiles || []).join(" | "));
  row[COL_IDX.Ad] = cText(rec.libraryUrl);
  row[COL_IDX["Brand's Ad Library"]] = cText(rec.advertiserUrl || rec.libraryUrl);
  row[COL_IDX["Saved by"]] = cText(email);
  row[COL_IDX["Ad ID"]] = cText(rec.id);
  return { values: row };
}

async function ensureBrandFolder(g: StoredGoogleState, brand: string): Promise<string> {
  const safeName = String(brand || "Unknown").slice(0, 80);
  const existingId = g.brandFolders?.[safeName];
  if (existingId && (await isDriveFileAlive(existingId))) return existingId;
  const f = await gApi<{ id: string }>("POST", "https://www.googleapis.com/drive/v3/files?fields=id", {
    name: safeName,
    mimeType: "application/vnd.google-apps.folder",
    parents: g.folderId ? [g.folderId] : undefined,
  });
  await setG({ brandFolders: { ...(g.brandFolders ?? {}), [safeName]: f.id } });
  return f.id;
}

async function uploadMediaToDrive(url: string, filename: string, parentId: string, localBlob?: Blob): Promise<string> {
  const blob = localBlob || (await (await fetch(url)).blob());
  const initRes = await gApi<Response>(
    "POST",
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink",
    { name: filename, parents: [parentId] },
    { raw: true, headers: { "X-Upload-Content-Type": blob.type || "application/octet-stream" } },
  );
  if (!initRes.ok) throw new Error(`Drive upload init failed (${initRes.status})`);
  const uploadUrl = initRes.headers.get("Location");
  if (!uploadUrl) throw new Error("Drive resumable location header missing");
  const upRes = await fetch(uploadUrl, { method: "PUT", body: blob });
  const data = (await upRes.json()) as { id: string; webViewLink?: string };
  return data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`;
}

export async function syncSavedAdToGoogle(
  rec: SavedAdRecord,
  onMutate: (patch: Partial<SavedAdRecord>) => Promise<void>,
): Promise<{ ok: boolean; files?: string[]; error?: string }> {
  try {
    let g = await getG();
    if (!g?.email) {
      return { ok: false, error: "Sign in to Google in Swipe File -> Settings first." };
    }
    g = await ensureSwipeSheet();
    const boardsState = await getBoardsState();
    const boardMap = Object.fromEntries(boardsState.boards.map((b: BoardItem) => [b.id, b.name]));

    const idCol = colLetter(COL_IDX["Ad ID"]);
    const lookup = await gApi<{ values?: string[][] }>(
      "GET",
      `https://sheets.googleapis.com/v4/spreadsheets/${g.sheetId}/values/${encodeURIComponent(`'${SHEET_TAB}'!${idCol}:${idCol}`)}`,
    );
    const existingRowIdx = (lookup.values || []).findIndex((r) => String(r[0]) === String(rec.id));
    const rowNumber = existingRowIdx > 0 ? existingRowIdx + 1 : 0;

    if (rowNumber > 0) {
      const startCol = colLetter(COL_IDX.Boards);
      const endCol = colLetter(COL_IDX.Notes);
      await gApi(
        "PUT",
        `https://sheets.googleapis.com/v4/spreadsheets/${g.sheetId}/values/${encodeURIComponent(`'${SHEET_TAB}'!${startCol}${rowNumber}:${endCol}${rowNumber}`)}?valueInputOption=RAW`,
        {
          values: [
            [
              (rec.boards || []).map((id) => boardMap[id]).filter(Boolean).join(", "),
              (rec.tags || []).join(", "),
              rec.notes || "",
            ],
          ],
        },
      );
      await onMutate({ synced: true });
      return { ok: true, files: rec.driveFiles || [] };
    }

    const files = (rec.driveFiles || []).slice();
    if (files.length === 0 && rec.media.length > 0) {
      const folderId = await ensureBrandFolder(g, rec.pageName);
      for (const [i, m] of rec.media.slice(0, 6).entries()) {
        let localBlob: Blob | undefined;
        try {
          localBlob = (await MediaVault.get(rec.id, i))?.blob;
        } catch {
          // fallback to remote fetch
        }
        try {
          const uploadedUrl = await uploadMediaToDrive(
            m.url,
            `${rec.id}_${i + 1}.${m.type === "video" ? "mp4" : "jpg"}`,
            folderId,
            localBlob,
          );
          files.push(uploadedUrl);
        } catch {
          // continue remaining files
        }
      }
    }

    const updatedRec: SavedAdRecord = { ...rec, driveFiles: files, synced: true };
    await gApi("POST", `https://sheets.googleapis.com/v4/spreadsheets/${g.sheetId}:batchUpdate`, {
      requests: [
        {
          appendCells: {
            sheetId: g.tabId,
            rows: [buildSheetRow(updatedRec, g.email || "", boardMap)],
            fields: "userEnteredValue,userEnteredFormat",
          },
        },
      ],
    });
    await onMutate({ synced: true, driveFiles: files });
    return { ok: true, files };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
