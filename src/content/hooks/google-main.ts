(() => {
  const w = window as unknown as Record<string, unknown>;
  if (w.__adScopeGoogleHooked) return;
  w.__adScopeGoogleHooked = true;

  const getSearchKey = (href: string) => {
    try {
      const u = new URL(href);
      const adv = (u.pathname.match(/\/advertiser\/(AR\w+)/) || [])[1] || "";
      return [adv, u.searchParams.get("domain") || "", u.searchParams.get("region") || ""].join("|");
    } catch {
      return "";
    }
  };

  let currentKey = getSearchKey(location.href);
  let seenIds = new Set<string>();
  let buffered: Array<{ t: number; item: unknown }> = [];

  function checkSearchReset() {
    const next = getSearchKey(location.href);
    if (next !== currentKey) {
      currentKey = next;
      seenIds = new Set();
    }
  }
  setInterval(checkSearchReset, 400);

  const isCreativeObj = (o: unknown): o is Record<string, unknown> =>
    Boolean(
      o &&
        typeof o === "object" &&
        !Array.isArray(o) &&
        typeof (o as Record<string, unknown>)["2"] === "string" &&
        /^CR\d{6,}/.test(String((o as Record<string, unknown>)["2"])) &&
        typeof (o as Record<string, unknown>)["1"] === "string" &&
        /^AR\d{6,}/.test(String((o as Record<string, unknown>)["1"])),
    );

  function postItems(items: unknown[]) {
    if (!items.length) return;
    try {
      window.postMessage({ source: "adscope-google-hook", items }, "*");
    } catch {
      // ignore
    }
  }

  function collectRpc(text: string, url: string) {
    checkSearchReset();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(String(text).replace(/^\)\]\}'\s*/, "")) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;
    const isDetail = /GetCreativeById/i.test(url);
    const list = Array.isArray(parsed["1"])
      ? (parsed["1"] as unknown[])
      : isCreativeObj(parsed["1"])
        ? [parsed["1"]]
        : [];

    const out: Array<{ kind: "detail" | "search"; c: Record<string, unknown> }> = [];
    for (const c of list) {
      if (!isCreativeObj(c)) continue;
      const cid = String(c["2"]);
      if (!isDetail && seenIds.has(cid)) continue;
      seenIds.add(cid);
      out.push({ kind: isDetail ? "detail" : "search", c });
    }
    if (!out.length) return;
    const t = Date.now();
    out.forEach((item) => buffered.push({ t, item }));
    if (buffered.length > 4000) buffered = buffered.slice(-3000);
    postItems(out);
  }

  const isTargetUrl = (u: string) =>
    /\/anji\/_\/rpc\/(SearchService\/SearchCreatives|LookupService\/GetCreativeById)/i.test(u || "");

  const origFetch = window.fetch;
  window.fetch = async function (...args: Parameters<typeof fetch>) {
    const res = await origFetch.apply(this, args);
    try {
      const url = String((args[0] instanceof Request ? args[0].url : args[0]) || "");
      if (isTargetUrl(url)) {
        res.clone().text().then((txt) => collectRpc(txt, url)).catch(() => {});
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
      const url = this.__adScopeUrl || "";
      this.addEventListener("load", () => {
        try {
          if (this.responseType === "" || this.responseType === "text") {
            collectRpc(this.responseText, url);
          } else if (this.responseType === "json" && this.response) {
            collectRpc(JSON.stringify(this.response), url);
          }
        } catch {
          // ignore
        }
      });
    }
    return origSend.call(this, body);
  };

  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== window || !e.data || e.data.source !== "adscope-google-panel") return;
    if (e.data.type === "hello") {
      checkSearchReset();
      postItems(buffered.map((x) => x.item));
    } else if (e.data.type === "since") {
      postItems(buffered.filter((x) => x.t >= e.data.t).map((x) => x.item));
    } else if (e.data.type === "reset") {
      seenIds = new Set();
      buffered = [];
    }
  });
})();
