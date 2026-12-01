# AdScope — Free Competitor Ad Intelligence, Offline Swipe File & Multi-Provider AI Studio

**AdScope** is a 100% free, unlimited Manifest V3 Chrome extension built for performance marketers, D2C founders, creative strategists, and agencies. Inspect any brand's tracking stack, capture live **Meta** and **Google** ads in real time, archive videos & images offline so they never expire, back up to **Excel/CSV/JSON or Google Sheets**, and chat with an **AI Text + Vision Strategist** powered by your own API keys with automatic failover.

Zero subscriptions. Zero credit walls. 100% local-first privacy.

---

## Why AdScope Helps (Value Breakdown)

| Common Ad Spy Pain Point | How AdScope Solves It |
| :--- | :--- |
| Monthly spy tools lock active filters, exports & video downloads behind paywalls | **100% Free & Unlimited Core:** Intercepts Meta Ad Library & Google Ads Transparency directly in your browser with zero backend subscription or usage limits |
| Ad media links expire (`fbcdn.net` / `simgad`) after brands turn off campaigns | **Offline Media Vault (`IndexedDB`):** Caches up to 6 images/videos per saved ad inside Chrome and extracts `0.1s`, `1.5s`, and `3.0s` video hook frames automatically |
| Single AI provider hits `429` rate limit mid-analysis | **Multi-Provider Auto-Failover:** Chain multiple keys across Gemini, OpenAI, Claude, NVIDIA NIM, OpenRouter, OmniRoute, FreeLLMAPI, Groq, and Ollama — auto-switches with smart cooldowns |
| Backup lock-in (either spreadsheet-only or local-only) | **Dual Backup System:** 1-click **Excel (`.xlsx`), CSV, and JSON Backup/Restore** locally OR optional **Google Sheets + Google Drive auto-sync** via your own free OAuth Client ID |
| Guessing whether a brand's funnel & tracking are broken | **Pre-Click Site Audit Popup:** Scans Meta Pixel, GA4, AW Google Ads, GTM, Server-Side GTM (`Stape`/`Elevar`), martech stack, active on-site offers, and coupon codes before opening their ads |

---

## System Architecture & How It Works

```mermaid
flowchart LR
    U["User Opens Brand Site"] --> POP["Popup Site Auditor (popup.tsx)"]
    POP -->|"Inject world:MAIN scan"| SITE["Scan Pixels, GTM, Offers & FB Links"]
    POP -->|"Launch Ad Library"| LIBS["Meta Ad Library & Google Ads Transparency"]

    LIBS -->|"world:MAIN fetch/XHR hook"| HOOKS["meta-main.ts & google-main.ts"]
    HOOKS -->|"window.postMessage"| PANEL["Shadow DOM Drawer & Card Strips (AdLibraryDrawer.tsx)"]

    PANEL -->|"Save / Download / Hash / Frames"| SW["MV3 Service Worker (background/index.ts)"]
    SW --> PARSE["Normalizer + Offer/Angle/Goal Rules"]
    SW --> IDB["IndexedDB MediaVault + chrome.storage.local"]
    SW --> OFF["Offscreen Hook Extractor (0.1s, 1.5s, 3.0s)"]

    SWIPE["Swipe File Studio (swipe.tsx)"] --> IDB
    SWIPE --> LOCAL["Local Exports: XLSX, CSV, JSON Backup/Restore"]
    SWIPE -->|"Optional BYO OAuth"| GSYNC["Google Sheets v4 + Drive v3 Backup"]

    PANEL -->|"Ask AI Chat / Vision"| AI["BYOK AI Auto-Failover Gateway"]
    SWIPE -->|"Ask AI Chat / Vision"| AI
```

---

## Creative Intelligence & Scoring Pipeline

Every ad captured on Meta Ad Library or Google Ads Transparency passes through deterministic local analysis (zero API keys required):

```mermaid
flowchart TD
    RAW["Raw Meta GraphQL or Google RPC Creative"] --> NORM["Normalize Copy, CTA, Dates, Media, UTM"]
    NORM --> BADGES["Rule-Based Performance Signals"]
    BADGES --> W["Winner: Active 21+ days + Sales/Buy CTA"]
    BADGES --> S["Scaling: 3+ collation versions"]
    BADGES --> N["New: Launched within last 7 days"]
    BADGES --> K["Killed fast: Stopped within 7 days"]

    NORM --> SEM["Extract Creative Angles, Offers & Likely Goal"]
    NORM --> CLUST["Concept Clustering (dHash Image + Copy Union-Find)"]
    NORM --> DIFF["Visit Diff (snap:pageId Snapshot Delta > 1h)"]
```

### How Key Subsystems Work
1. **Live Network Interception (`meta-main.ts`, `google-main.ts`):** Runs at `document_start` in `world: "MAIN"`, wraps `window.fetch` and `XMLHttpRequest.prototype.open/send`, and forwards only matching ad payloads to the isolated Shadow DOM panel via `window.postMessage`.
2. **Google Preview & Protobuf Decoding (`google-preview.ts`):** Decompresses Google Ads Transparency `overlay=` gzip protobuf strings using `DecompressionStream("gzip")` + wire parser (`decodeProtoNamedFields`), and parses `content.js` ad preview bundles for headlines, descriptions, CTAs, and YouTube IDs.
3. **Visual Concept Clustering (`insights.ts`):** Converts creative thumbnails into 9×8 grayscale `64-bit dHash` fingerprints via `OffscreenCanvas`, computes bit-level Hamming distance, and merges visually similar + copy-matched creatives using Union-Find.
4. **Offline Video Vault & Hook Frames (`media-vault.ts`, `offscreen.ts`):** Stores full media blobs inside IndexedDB `adscope-media` (`unlimitedStorage`) and seeks a hidden `<video>` element in Chrome's Offscreen Document at `0.1s`, `1.5s`, and `3.0s` to generate thumbnail hook frames.

---

## BYOK Text + Vision AI Chat & Auto-Failover Flow

Use AI when you want deep qualitative analysis — **Text Copy Rewrites, Hook Variations, UGC Scripts, or Visual Creative Audits** using ad images and extracted `0.1s / 1.5s / 3.0s` video hook frames:

```mermaid
sequenceDiagram
    participant User as AdScope AI Drawer
    participant BG as Service Worker AI Gateway
    participant Vault as IndexedDB / Background Fetch
    participant P1 as Priority 1 (e.g. Gemini Vision)
    participant P2 as Priority 2 (e.g. OpenRouter / NVIDIA)

    User->>BG: Send prompt + chat history (+ optional Vision toggle)
    BG->>Vault: Fetch ad thumbnail / video hook frames as base64
    BG->>BG: Filter enabled, non-cooldown, vision-capable profiles
    BG->>P1: Send system + history + text + images
    P1-->>BG: HTTP 429 Quota Exceeded (Retry-After: 60s)
    BG->>BG: Save cooldownUntil + lastError for Priority 1
    BG->>P2: Auto-failover seamlessly with full context
    P2-->>BG: 200 OK Analysis & Hook Variations
    BG-->>User: Render reply + provider & failover badge
```

### Supported AI Providers (Zero Backend Proxy)
| Preset | Protocol | Vision Support | Best Use Case |
| :--- | :--- | :---: | :--- |
| **Google Gemini** | Native `gemini` | Yes | Fast multimodal hook & video frame analysis |
| **OpenAI** | `openai-compatible` | Yes | `gpt-4o-mini` / `gpt-4o` copy & vision review |
| **Anthropic Claude** | Native `anthropic` | Yes | Nuanced direct-response copy & funnel strategy |
| **NVIDIA NIM** | `openai-compatible` | Yes | High-credit free tier (`Llama 3.3` / `Llama 3.2 Vision`) |
| **OpenRouter** | `openai-compatible` | Yes | Single key access to free & paid `:free` models |
| **OmniRoute** | `openai-compatible` | Yes | Local/cloud unified routing endpoint |
| **FreeLLMAPI** | `openai-compatible` | Configurable | Auto-skipped for vision requests if Vision is off |
| **Groq** | `openai-compatible` | Yes | Low-latency Llama inference |
| **Ollama (Local)** | `openai-compatible` | Yes | 100% offline local analysis (`localhost:11434/v1`) |
| **Custom Endpoint** | `openai-compatible` | Configurable | Any LiteLLM, vLLM, or custom OpenAI proxy |

---

## Dual Backup Setup Guide

### Option A: 100% Local Backup (Zero Setup)
Open **Swipe File Studio**:
- **Excel (`.xlsx`):** Multi-column spreadsheet export ready for team sharing.
- **CSV:** Formula-injection safe UTF-8 CSV.
- **JSON Backup & Restore:** Exports all saved `swipe:*` records, tags, notes, and `adscope_boards_v1` boards/folders into a portable JSON file that restores cleanly onto another machine.

### Option B: Google Sheets + Google Drive Auto-Sync (Optional)
Because Chrome extension OAuth tokens bind to your own Chrome Extension ID:
1. Open **Swipe File → Settings** and copy the exact Redirect URI shown under **Optional Google Sheets + Drive Auto-Backup** (`https://<extension-id>.chromiumapp.org/`).
2. In **Google Cloud Console**, enable **Google Sheets API** and **Google Drive API**, create an **OAuth Client ID** (Application type: *Web application* or *Chrome Extension*), and add the Redirect URI.
3. Paste your `xxxx.apps.googleusercontent.com` Client ID into **AdScope Settings** and click **Sign in with Google** (`drive.file` scope — AdScope can only access the spreadsheet & folder it creates).

---

## Project Structure

```text
AdScope/
├── public/
│   ├── manifest.json                 # Chrome MV3 manifest & content script declarations
│   └── icons/                        # Generated PNG extension icons (16, 32, 48, 128)
├── scripts/
│   └── build.mjs                     # Multi-target Vite MV3 compiler
├── src/
│   ├── shared/
│   │   ├── types.ts                  # Typed ad schemas, boards, site audit & AI contracts
│   │   ├── presets.ts                # 10 built-in BYOK AI provider presets
│   │   ├── storage.ts                # chrome.storage.local state & provider health
│   │   ├── media-vault.ts            # IndexedDB adscope-media offline blob vault
│   │   ├── ad-parsers.ts             # Meta/Google normalizers & gzip protobuf decoder
│   │   ├── insights.ts               # dHash clustering & visit snapshot diff engine
│   │   ├── site-scanner.ts           # Brand pixel, tag, tech stack & offer auditor
│   │   └── exports.ts                # XLSX, formula-safe CSV & JSON backup/restore
│   ├── background/
│   │   ├── index.ts                  # Service worker hub, offscreen controller & caching
│   │   ├── ai/gateway.ts             # Multi-provider AI chat + vision failover router
│   │   ├── google-sync.ts            # Optional Google OAuth, Sheets & Drive backup
│   │   ├── google-preview.ts         # Google creative preview & simgad fetcher
│   │   └── page-resolver.ts          # Public Facebook slug -> Page ID lookup
│   ├── components/
│   │   ├── AdChatDrawer.tsx          # Multimodal Text + Vision AI Chat Drawer
│   │   └── ProvidersPanel.tsx        # Multi-provider priority queue & Test Key UI
│   ├── content/
│   │   ├── hooks/                    # MAIN world fetch/XHR hooks (Meta & Google)
│   │   └── panels/                   # Shadow DOM floating drawer & inline card strips
│   └── pages/
│       ├── popup.tsx                 # Toolbar site auditor & library launcher
│       ├── swipe.tsx                 # Full-tab Swipe File Studio & dual backup UI
│       └── offscreen.ts              # Offscreen HTML5 video hook frame extractor
└── tests/                            # Vitest unit test suites
```

---

## Development, Testing & Chrome Install

```bash
# Install dependencies
npm install

# Run TypeScript check, Vitest unit tests, and production MV3 build
npm run typecheck
npm test
npm run build
```

### Load in Chrome (`dist/`)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `AdScope/dist`.
3. Visit any brand website and click the **AdScope** toolbar icon, or open **Swipe File → Settings** to configure your BYOK AI keys and optional Google OAuth Client ID.

---

## Privacy & Security Notes
- **Local-First Keys:** Your AI API keys, Google OAuth token, saved ads, and cached videos live exclusively inside your local Chrome profile (`chrome.storage.local` & `IndexedDB`).
- **Least-Privilege Drive Access:** Optional Google backup requests only `drive.file`, meaning the extension cannot read or list unrelated files in your Google Drive.
- **CSV Formula Safety:** Exported cells starting with `=`, `+`, `-`, or `@` are automatically escaped to prevent spreadsheet formula injection.
