# AdScope — Free Ad Spy, Tracker Audit, Offline Swipe File & Multi-Provider AI Chat

**AdScope** is a 100% free, unlimited Manifest V3 Chrome extension for competitor ad research across **Meta Ad Library** and **Google Ads Transparency Center**, website pixel/tech auditing, offline video/image swipe archiving, **dual backup (Local Excel/CSV/JSON + Optional Google Sheets/Drive)**, and **BYOK Text + Vision AI Chat with Auto-Failover**.

---

## Architecture Overview

```mermaid
flowchart LR
    P["Toolbar Popup (src/pages/popup.tsx)"] -->|"Inject world:MAIN scan"| SITE["Brand Website DOM & Pixels"]
    P -->|"Open Search / Page"| LIBS["Meta Ad Library & Google Ads Transparency"]

    LIBS -->|"world:MAIN fetch/XHR hook"| HOOKS["meta-main.ts & google-main.ts"]
    HOOKS -->|"window.postMessage"| DRAWER["Shadow DOM Panels (AdLibraryDrawer.tsx)"]

    DRAWER -->|"Save / Cache Media / Frames / Hash"| SW["MV3 Service Worker (src/background/index.ts)"]
    SW --> VAULT["IndexedDB adscope-media + chrome.storage.local"]
    SW --> OFF["Offscreen Video Keyframes (0.1s, 1.5s, 3s)"]
    SW -->|"Optional BYO OAuth"| GSYNC["Google Sheets v4 + Drive v3 Backup"]

    SW -->|"Multi-Provider Failover"| AI["AI Gateway (Gemini / OpenAI / Claude / NVIDIA / OpenRouter / OmniRoute / Groq / Ollama)"]
    SWIPE["Swipe File & AI Studio (src/pages/swipe.tsx)"] -->|"Chat + Vision + XLSX/CSV/JSON"| SW
```

---

## Key Features
- **Zero-Cost Core (No AI Key Needed):**
  - **Website Pixel & Tech Auditor:** Scans Meta Pixels, GA4, Google Ads, GTM, `dataLayer`, Server-Side GTM, 40+ storefront/checkout/CRM/analytics tools, active offers & coupon codes.
  - **Meta + Google Ad Library Inspector:** Intercepts loaded ads in real time, tags `Winner` (21d+ + buy button), `Scaling` (`3+` versions), `New`, `Killed fast`, infers Campaign Goals, Creative Angles, and Offers, groups ads into visual+copy **Concepts (`dHash`)**, and tracks **New since last visit**.
  - **Offline Swipe File + Boards:** Caches ad videos/images locally in IndexedDB so ads play even after brands stop running them, plus extracts video hook keyframes (`0.1s`, `1.5s`, `3s`).
- **Dual Backup System:**
  - **Local (1-click, zero setup):** Excel (`.xlsx`), formula-safe CSV, JSON full Backup & Restore, and bulk media downloads.
  - **Google Sheets & Drive (Optional BYO OAuth):** Paste your own Google Cloud OAuth Client ID in Swipe File Settings to auto-sync rows + media files to Google Drive.
- **BYOK Text + Vision AI Chat (`AdChatDrawer`):**
  - Chat over any single ad (including image/video hook frames via Vision) or across all loaded competitor ads.
  - Supports **Google Gemini, OpenAI, Anthropic Claude, NVIDIA NIM, OpenRouter, OmniRoute, FreeLLMAPI, Groq, Ollama, and Custom OpenAI-compatible** providers with automatic priority failover on `429`/quota/`5xx` errors.

---

## Verification & Load in Chrome

```bash
npm install
npm run typecheck
npm test
npm run build
```

1. Open `chrome://extensions` and turn ON **Developer mode**.
2. Click **Load unpacked** and select `d:\Karan\AdScope\dist`.
3. Open any brand website and click the **AdScope** icon!
