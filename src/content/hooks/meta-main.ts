(() => {
  const w = window as unknown as Record<string, unknown>;
  if (w.__adScopeMetaHooked) return;
  w.__adScopeMetaHooked = true;

  const SEARCH_PARAMS = [
    "q",
    "view_all_page_id",
    "country",
    "active_status",
    "ad_type",
    "media_type",
    "search_type",
    "id",
  ];
  const getSearchKey = (href: string) => {
    try {
      const u = new URL(href);
      return SEARCH_PARAMS.map((k) => u.searchParams.get(k) || "").join("|");
    } catch {
      return "";
    }
  };

  let currentKey = getSearchKey(location.href);
  let seenIds = new Set<string>();
  let buffered: Array<{ t: number; ad: unknown }> = [];

  function checkSearchReset() {
    const next = getSearchKey(location.href);
    if (next !== currentKey) {
      currentKey = next;
      seenIds = new Set();
    }
  }
  setInterval(checkSearchReset, 400);

  function extractAds(obj: unknown, out: unknown[], depth: number) {
    if (!obj || typeof obj !== "object" || depth > 80) return;
    if (Array.isArray(obj)) {
      for (const item of obj) extractAds(item, out, depth + 1);
      return;
    }
    const rec = obj as Record<string, unknown>;
    if (rec.ad_archive_id && rec.snapshot && typeof rec.snapshot === "object") {
      const id = String(rec.ad_archive_id);
      if (!seenIds.has(id)) {
        seenIds.add(id);
        out.push(rec);
      }
      return;
    }
    for (const k of Object.keys(rec)) {
      const val = rec[k];
      if (val && typeof val === "object") extractAds(val, out, depth + 1);
    }
  }

  function parsePayloadText(raw: string): unknown[] {
    const out: unknown[] = [];
    if (!raw || raw.indexOf("ad_archive_id") === -1) return out;
    const stripPrefix = (s: string) => s.replace(/^\s*for\s*\(;;\);/, "").trim();
    let parsedLine = false;
    for (const line of raw.split("\n")) {
      const s = stripPrefix(line);
      if (!s) continue;
      try {
        extractAds(JSON.parse(s), out, 0);
        parsedLine = true;
      } catch {
        // ignore line
      }
    }
    if (!parsedLine) {
      try {
        extractAds(JSON.parse(stripPrefix(raw)), out, 0);
      } catch {
        // ignore
      }
    }
    return out;
  }

  function postAds(ads: unknown[]) {
    if (!ads.length) return;
    try {
      window.postMessage({ source: "adscope-meta-hook", ads }, "*");
    } catch {
      // ignore
    }
  }

  function collectText(text: string) {
    checkSearchReset();
    const ads = parsePayloadText(text);
    if (ads.length) {
      const t = Date.now();
      ads.forEach((ad) => buffered.push({ t, ad }));
      if (buffered.length > 4000) buffered = buffered.slice(-3000);
      postAds(ads);
    }
  }

  const isTargetUrl = (url: string) => /graphql|ads\/library|\/api\//i.test(url || "");

  const origFetch = window.fetch;
  window.fetch = async function (...args: Parameters<typeof fetch>) {
    const res = await origFetch.apply(this, args);
    try {
      const url = String((args[0] instanceof Request ? args[0].url : args[0]) || "");
      if (isTargetUrl(url)) {
        res.clone().text().then(collectText).catch(() => {});
      }
    } catch {
      // ignore
    }
    return res;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest & { __adScopeUrl?: string },
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    this.__adScopeUrl = String(url);
    return origOpen.apply(
      this,
      [method, url, ...rest] as unknown as Parameters<XMLHttpRequest["open"]>,
    );
  };
  XMLHttpRequest.prototype.send = function (
    this: XMLHttpRequest & { __adScopeUrl?: string },
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    if (isTargetUrl(this.__adScopeUrl || "")) {
      this.addEventListener("load", () => {
        try {
          if (this.responseType === "" || this.responseType === "text") {
            collectText(this.responseText);
          }
        } catch {
          // ignore
        }
      });
    }
    return origSend.call(this, body);
  };

  function scanInitialJsonScripts() {
    document
      .querySelectorAll<HTMLScriptElement & { __adScopeDone?: boolean }>('script[type="application/json"]')
      .forEach((el) => {
        if (el.__adScopeDone) return;
        el.__adScopeDone = true;
        const txt = el.textContent;
        if (txt && txt.indexOf("ad_archive_id") !== -1) collectText(txt);
      });
  }

  document.addEventListener("DOMContentLoaded", scanInitialJsonScripts);
  let ticks = 0;
  const timer = setInterval(() => {
    scanInitialJsonScripts();
    if (++ticks > 20) clearInterval(timer);
  }, 1500);

  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== window || !e.data || e.data.source !== "adscope-meta-panel") return;
    if (e.data.type === "hello") {
      checkSearchReset();
      scanInitialJsonScripts();
      postAds(buffered.map((x) => x.ad));
    } else if (e.data.type === "since") {
      postAds(buffered.filter((x) => x.t >= e.data.t).map((x) => x.ad));
    } else if (e.data.type === "reset") {
      seenIds = new Set();
      buffered = [];
    }
  });
})();
