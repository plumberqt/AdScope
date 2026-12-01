import type {
  AdBadge,
  AdMediaItem,
  CampaignGoal,
  NormalizedAd,
} from "./types.ts";

const DAY_MS = 86_400_000;

export const NO_ANGLE = "No clear angle";

export const GOAL_DEFS: Record<
  Exclude<CampaignGoal, "">,
  { label: string; color: string; buttons: string[] }
> = {
  sales: {
    label: "Sales",
    color: "#22c55e",
    buttons: [
      "shop now",
      "buy now",
      "order now",
      "get offer",
      "get offers",
      "buy tickets",
      "shop on website",
    ],
  },
  leads: {
    label: "Leads",
    color: "#a78bfa",
    buttons: [
      "sign up",
      "subscribe",
      "get quote",
      "apply now",
      "book now",
      "contact us",
      "call now",
      "request time",
      "register now",
      "get started",
      "book appointment",
    ],
  },
  messages: {
    label: "Messages",
    color: "#2dd4bf",
    buttons: [
      "send message",
      "send whatsapp message",
      "whatsapp",
      "message us",
      "send instagram message",
      "chat with us",
    ],
  },
  traffic: {
    label: "Traffic",
    color: "#fbbf24",
    buttons: [
      "learn more",
      "see more",
      "see menu",
      "visit website",
      "view more",
      "read more",
      "visit site",
    ],
  },
  app: {
    label: "App installs",
    color: "#f472b6",
    buttons: [
      "install now",
      "use app",
      "play game",
      "download",
      "install app",
      "open app",
      "install",
      "get app",
      "get the app",
    ],
  },
  awareness: {
    label: "Awareness",
    color: "#60a5fa",
    buttons: ["", "watch more", "watch video", "like page", "follow", "listen now", "no button"],
  },
};

const ANGLE_RULES: Array<[string, RegExp]> = [
  [
    "Founder story",
    /\b(founder|co-?founder|i started|we started|our story|why i (built|made|created)|started this brand)\b/i,
  ],
  [
    "UGC / testimonial",
    /\b(i tried|i('ve| have) been using|my (skin|hair|face|body|kid|son|daughter|husband|wife)|honest review|obsessed|game ?changer|pov:?|unbox(ing)?|i (love|can't stop)|holy grail|ran out|reorder(ed)?)\b/i,
  ],
  [
    "Social proof",
    /(\b\d[\d,.]*\s*(\+|k|lakh|l|million)?\+?\s*(happy |satisfied )?(customers|reviews|users|people|orders|families)\b|\brated\b|★|⭐|\bbest\s?sell(er|ing)\b|\bloved by\b|\b(trusted|chosen) by\b|\bviral\b|\bsold out\b|\b#1\b)/i,
  ],
  [
    "Problem / solution",
    /\b(tired of|struggling|struggle with|say goodbye|no more|fix(es)?|problem|finally|solution|without the|stop (wasting|worrying)|hate when|sick of|instead of)\b/i,
  ],
  [
    "Comparison",
    /\b(vs\.?|versus|compared to|better than|unlike other|alternative to|switch(ed)? from|cheaper than)\b/i,
  ],
  [
    "Educational",
    /\b(how to (use|make|get|choose|wear|style|apply)|\d+ tips|did you know|here'?s why|the science (of|behind)|myth|step[- ]by[- ]step|guide to|explained)\b/i,
  ],
  [
    "Offer-led",
    /(\d{1,2}\s?%\s*(off|discount)|\bflat\s*(₹|rs\.?|\$)?\s?\d|\bbogo\b|buy\s*\d+\s*get\s*\d+|\bsale\b|\buse code\b|\bfree (shipping|delivery|gift)\b|\bhalf[- ]price\b)/i,
  ],
  [
    "New launch",
    /\b(new launch|just (launched|dropped|landed)|introducing|meet the new|now available|new arrival|new collection|launch offer)\b/i,
  ],
  [
    "Urgency",
    /\b(limited (time|stock|edition|period)|ends (today|tonight|soon|in)|last (day|chance|few)|hurry|only \d+ left|selling fast|today only|don'?t miss)\b/i,
  ],
  [
    "Gifting / occasion",
    /\b(gift(ing)?|diwali|festive|festival|wedding|birthday|valentine|rakhi|holi|eid|christmas|new year|mother'?s day|father'?s day|anniversary)\b/i,
  ],
];

export const ALL_ANGLES = ANGLE_RULES.map(([name]) => name);

export function detectOffers(text: string): string[] {
  const t = text || "";
  const found = new Set<string>();
  const pct =
    t.match(/(?:up\s*to\s*|flat\s*|extra\s*|get\s*|save\s*)?(\d{1,2})\s?%\s*(?:off|discount|cashback)/i) ||
    t.match(/(?:flat|get|save|extra)\s*(\d{1,2})\s?%/i);
  if (pct) found.add(`${pct[1]}% off`);
  if (/(?:flat|save|get)\s*(?:₹|rs\.?|inr|\$)\s?\d/i.test(t)) found.add("Flat discount");
  if (/\bbogo\b|buy\s*\d+\s*get\s*\d+|buy\s*1\s*\+\s*1|\b1\s*\+\s*1\b/i.test(t)) found.add("Buy X Get Y");
  if (/free\s*(shipping|delivery)/i.test(t)) found.add("Free shipping");
  if (/free\s*gift|free\s+\w+\s+worth/i.test(t)) found.add("Free gift");
  if (/\bcod\b|cash\s*on\s*delivery/i.test(t)) found.add("COD");
  const code = t.match(/\b(?:code|coupon|promo)\s*[:\-]?\s*["'“]?([A-Z][A-Z0-9]{3,14})\b/);
  if (code) found.add(`Code ${code[1]}`);
  if (
    /limited\s*(time|stock|edition|period)|ends\s*(today|tonight|soon|in)|last\s*(day|chance|few)|hurry|only\s*\d+\s*left|selling\s*fast/i.test(
      t,
    )
  ) {
    found.add("Urgency");
  }
  if (/\bsale\b/i.test(t)) found.add("Sale");
  const price = t.match(/(?:₹|rs\.?\s?|inr\s?|\$)\s?(\d[\d,]*)/i);
  if (price) found.add(`Price ${price[0].trim()}`);
  if (/new\s*(launch|arrival|collection|drop)|just\s*(launched|dropped)|introducing/i.test(t)) {
    found.add("New launch");
  }
  if (/review|rated|★|⭐|customers?\s*love|bestsell/i.test(t)) found.add("Social proof");
  return [...found];
}

export function detectAngles(text: string): string[] {
  const cleaned = String(text || "")
    .replace(/\{\{[^}]+\}\}/g, " ")
    .replace(/\b(learn more|shop now|order now|buy now|see more|sign up|get offer)\b/gi, " ");
  const matched = ANGLE_RULES.filter(([, re]) => re.test(cleaned)).map(([name]) => name);
  return matched.length ? matched : [NO_ANGLE];
}

export function goalFromButton(cta: string): CampaignGoal {
  const c = String(cta || "").toLowerCase().replace(/\s+/g, " ").trim();
  for (const key of Object.keys(GOAL_DEFS) as Array<Exclude<CampaignGoal, "">>) {
    if (GOAL_DEFS[key].buttons.includes(c)) return key;
  }
  return "";
}

export function inferGoogleGoal(ad: {
  cta?: string;
  link?: string;
  visurl?: string;
  title?: string;
  body?: string;
  format?: string;
}): { goal: CampaignGoal; why: string } {
  const cta = String(ad.cta || "").trim();
  const btnGoal = cta ? goalFromButton(cta) : "";
  if (btnGoal) return { goal: btnGoal, why: `from the "${cta}" button` };

  const link = String(ad.link || ad.visurl || "").toLowerCase();
  if (/play\.google\.com|apps\.apple\.com|itunes\.apple\.com/.test(link)) {
    return { goal: "app", why: "link points to an app store" };
  }
  if (/wa\.me\/|whatsapp\.com/.test(link)) {
    return { goal: "messages", why: "link opens WhatsApp" };
  }
  const path = link.replace(/^https?:\/\/[^/]+/, "");
  if (/\/(products?|collections|shop|cart|p)\//.test(path + "/")) {
    return { goal: "sales", why: "link goes to a shop or product page" };
  }
  if (/\/(contact|book|booking|apply|register|signup|sign-up|enquir|inquir|quote|demo|consult)/.test(path)) {
    return { goal: "leads", why: "link goes to a booking or lead form" };
  }

  const text = [ad.title, ad.body].filter(Boolean).join(" \n ");
  const matchRule = (rx: RegExp) => {
    const m = text.match(rx);
    return m ? `ad says "${m[0].trim()}"` : "";
  };

  const checks: Array<[Exclude<CampaignGoal, "">, RegExp]> = [
    [
      "leads",
      /\b(book (a|an|your|now|free)|get (a |your )?(free )?quotes?|enquire|enquiry|inquiry|apply (now|today|online)|register (now|today|free)|sign ?up|free (consultation|demo|trial|audit|session)|call (us|now|today)|contact us|request (a )?(call|demo|callback|quote))\b/i,
    ],
    ["app", /\b(download (the|our) app|get the app|install (the |our )?app|on google play|on the app store)\b/i],
    ["messages", /\b(whats ?app (us|now)|chat (with us|now)|message us)\b/i],
    ["sales", /\b(buy|shop|order|sale|discount|deals?|prices?|cod|cash on delivery|free (shipping|delivery)|add to cart|best ?sellers?)\b|\d{1,3}\s?%(\s?off)?|₹\s?[\d,]+|\brs\.?\s?[\d,]+/i],
  ];

  for (const [goal, rx] of checks) {
    const why = matchRule(rx);
    if (why) return { goal, why };
  }

  if (ad.format === "Video") {
    return { goal: "awareness", why: "video ad without direct sales/lead cue" };
  }
  return { goal: "", why: "" };
}

const META_FORMATS: Record<string, string> = {
  VIDEO: "Video",
  IMAGE: "Image",
  CAROUSEL: "Carousel",
  DPA: "Catalog",
  DCO: "Dynamic",
  MULTI_IMAGES: "Carousel",
  MULTI_VIDEOS: "Carousel",
  MULTI_MEDIA: "Carousel",
  PAGE_LIKE: "Page like",
  EVENT: "Event",
};

function readText(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  const obj = val as { text?: string; markup?: { __html?: string } };
  if (typeof obj.text === "string") return obj.text;
  if (typeof obj.markup?.__html === "string") {
    return obj.markup.__html.replace(/<[^>]+>/g, "");
  }
  return "";
}

function titleCasePlatform(raw: string): string {
  const s = String(raw || "").toLowerCase().replace(/_/g, " ");
  if (s === "facebook") return "FB";
  if (s === "instagram") return "IG";
  if (s === "audience network") return "Audience Net";
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

function extractFbSlug(uri: string): string {
  const m = String(uri || "").match(/facebook\.com\/(?:pg\/)?([^/?#]+)/i);
  return m && !/^(profile\.php|people|pages)$/i.test(m[1]) ? m[1].toLowerCase() : "";
}

export function normalizeMetaAd(raw: Record<string, unknown>, now = Date.now()): NormalizedAd {
  const s = (raw.snapshot ?? {}) as Record<string, unknown>;
  const cards = Array.isArray(s.cards) ? (s.cards as Array<Record<string, unknown>>) : [];
  const c0 = cards[0] ?? {};

  const start = raw.start_date ? Number(raw.start_date) * 1000 : null;
  const end = raw.end_date ? Number(raw.end_date) * 1000 : null;
  const active = raw.is_active !== false;
  const until = active || !end ? now : end;
  const days = start ? Math.max(1, Math.round((until - start) / DAY_MS)) : null;

  const body = readText(s.body) || readText(c0.body);
  const title = readText(s.title) || readText(c0.title);
  const desc = readText(s.link_description) || readText(c0.link_description);
  const cta = String(s.cta_text || c0.cta_text || "");
  const link = String(s.link_url || c0.link_url || "");

  const media: AdMediaItem[] = [];
  const addImg = (item: Record<string, unknown>) => {
    const url = String(
      item.original_image_url || item.resized_image_url || item.watermarked_resized_image_url || "",
    );
    if (url) media.push({ type: "image", url });
  };
  const addVid = (item: Record<string, unknown>) => {
    const url = String(
      item.video_hd_url ||
        item.video_sd_url ||
        item.watermarked_video_hd_url ||
        item.watermarked_video_sd_url ||
        "",
    );
    if (url) {
      media.push({
        type: "video",
        url,
        thumb: String(item.video_preview_image_url || ""),
      });
    }
  };

  if (Array.isArray(s.images)) (s.images as Array<Record<string, unknown>>).forEach(addImg);
  if (Array.isArray(s.videos)) (s.videos as Array<Record<string, unknown>>).forEach(addVid);
  for (const c of cards) {
    if (c.video_hd_url || c.video_sd_url) addVid(c);
    else addImg(c);
  }

  let thumb = "";
  for (const m of media) {
    thumb = m.type === "image" ? m.url : (m.thumb ?? "");
    if (thumb) break;
  }

  let format = META_FORMATS[String(s.display_format || "").toUpperCase()] || "";
  if (!format) {
    if (cards.length > 1) format = "Carousel";
    else if (media.some((m) => m.type === "video")) format = "Video";
    else format = "Image";
  }
  if (/\{\{\s*product\./i.test(body + title)) format = "Catalog";

  let landing = "";
  const utm: Record<string, string> = {};
  try {
    const u = new URL(link);
    landing = u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname.replace(/\/$/, ""));
    u.searchParams.forEach((v, k) => {
      if (/^utm_/i.test(k)) utm[k.replace(/^utm_/i, "")] = v;
    });
  } catch {
    // ignore invalid URL
  }

  const hasTpl = (x: string) => /\{\{[^}]+\}\}/.test(x || "");
  const cardText = cards.map((c) => readText(c.body) || readText(c.title)).find((x) => x && !hasTpl(x)) ?? "";
  let hook = body.split("\n").map((x) => x.trim()).find(Boolean) || title || "";
  if (hasTpl(hook)) {
    hook =
      cardText ||
      (format === "Catalog" || format === "Dynamic"
        ? "Catalog ad: dynamic copy per product"
        : hook.replace(/\{\{[^}]+\}\}/g, "").trim());
  }
  hook = hook.slice(0, 160);

  const versions = Number(raw.collation_count) || 1;
  const badges: AdBadge[] = [];
  if (active && (days ?? 0) >= 21 && goalFromButton(cta) === "sales") badges.push("winner");
  if (versions >= 3) badges.push("scaling");
  if (active && (days ?? 999) <= 7) badges.push("new");
  if (!active && days !== null && days <= 7) badges.push("killed");

  const combinedText = [
    body,
    title,
    desc,
    ...cards.map((c) => `${readText(c.body)} ${readText(c.title)}`),
  ].join(" \n ");

  const goal = goalFromButton(cta);
  const id = String(raw.ad_archive_id);

  return {
    id,
    source: "meta",
    pageName: String(s.page_name || raw.page_name || "Unknown page"),
    pageId: String(s.page_id || raw.page_id || ""),
    pageSlug: extractFbSlug(String(s.page_profile_uri || raw.page_profile_uri || "")),
    start,
    end,
    active,
    days,
    versions,
    platforms: (Array.isArray(raw.publisher_platform) ? (raw.publisher_platform as string[]) : []).map(
      titleCasePlatform,
    ),
    format,
    body,
    title,
    desc,
    cta,
    goal,
    goalWhy: cta ? `from the "${cta}" button` : "no CTA button",
    link,
    landing,
    utm,
    hook,
    offers: detectOffers(combinedText),
    angles: detectAngles(combinedText),
    media,
    thumb,
    badges,
    libraryUrl: `https://www.facebook.com/ads/library/?id=${id}`,
  };
}

// ---- Google Ads Transparency Parser & Gzip Protobuf Decoder ----

const G_FORMAT_MAP: Record<number, string> = { 1: "Text", 2: "Image", 3: "Video" };

function parseGTime(val: unknown): number | null {
  if (!val || typeof val !== "object" || Array.isArray(val)) return null;
  const s = String((val as Record<string, unknown>)["1"] ?? "");
  return /^\d{9,11}$/.test(s) ? Number(s) * 1000 : null;
}

const unescapeEntities = (s: string) =>
  String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

function extractGooglePreviewRefs(obj: unknown) {
  const out = { image: "", preview: "", videoId: "" };
  const seen = new Set<string>();

  const walk = (v: unknown, depth: number) => {
    if (v == null || depth > 12) return;
    if (typeof v === "string") {
      if (seen.has(v)) return;
      seen.add(v);
      if (/<img/i.test(v)) {
        const src = (v.match(/src=["']([^"']+)["']/i) || [])[1];
        if (src && !out.image) out.image = unescapeEntities(src);
      }
      const urls = v.match(/https?:\/\/[^"'\s<>]+/g) || [];
      for (let u of urls) {
        u = unescapeEntities(u);
        if (/ytimg\.com\/vi\/([\w-]{6,})/.test(u) && !out.videoId) {
          out.videoId = u.match(/ytimg\.com\/vi\/([\w-]{6,})/)![1];
        } else if (
          /youtube\.com\/(?:watch\?v=|embed\/)([\w-]{6,})|youtu\.be\/([\w-]{6,})/.test(u) &&
          !out.videoId
        ) {
          const m = u.match(/youtube\.com\/(?:watch\?v=|embed\/)([\w-]{6,})|youtu\.be\/([\w-]{6,})/)!;
          out.videoId = m[1] || m[2];
        } else if (/simgad|\.(jpe?g|png|gif|webp)(\?|$)/i.test(u) && !out.image) {
          out.image = u;
        } else if (/content\.js|displayads-formats|\/ads\/preview\//i.test(u) && !out.preview) {
          out.preview = u;
        }
      }
      return;
    }
    if (typeof v === "object") {
      for (const k of Object.keys(v as Record<string, unknown>)) {
        walk((v as Record<string, unknown>)[k], depth + 1);
      }
    }
  };

  walk(obj, 0);
  return out;
}

export function finalizeGoogleAd(partial: Partial<NormalizedAd> & {
  id: string;
  pageId: string;
  first?: number | null;
  last?: number | null;
  visurl?: string;
}, now = Date.now()): NormalizedAd {
  const first = partial.first ?? partial.start ?? null;
  const last = partial.last ?? partial.end ?? null;
  const active = Boolean(last && now - last < 3 * DAY_MS);
  const days = first && last ? Math.max(1, Math.round((last - first) / DAY_MS) + 1) : null;

  let link = String(partial.visurl || partial.domain || "").trim();
  let landing = "";
  if (link) {
    if (!/^https?:\/\//i.test(link)) link = "https://" + link.replace(/^\/+/, "");
    try {
      const u = new URL(link);
      landing = u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname.replace(/\/$/, ""));
    } catch {
      link = "";
    }
  }

  const youtube = partial.videoId ? `https://www.youtube.com/watch?v=${partial.videoId}` : "";
  const thumb =
    partial.image ||
    (partial.videoId ? `https://i.ytimg.com/vi/${partial.videoId}/hqdefault.jpg` : "");
  const media: AdMediaItem[] = partial.image ? [{ type: "image", url: partial.image }] : [];

  const title = partial.title || "";
  const body = partial.body || "";
  const cta = partial.cta || "";
  const format = partial.format || "Text";

  const goalRes = inferGoogleGoal({ cta, link, visurl: partial.visurl, title, body, format });
  const badges: AdBadge[] = [];
  if (active && (days ?? 0) >= 21) badges.push("winner");
  if (first && now - first <= 7 * DAY_MS) badges.push("new");
  if (!active && days !== null && days <= 7) badges.push("killed");

  const combined = [title, body].filter(Boolean).join(" \n ");

  return {
    id: partial.id,
    source: "google",
    pageName: partial.pageName || "",
    pageId: partial.pageId,
    start: first,
    end: last,
    active,
    days,
    versions: 1,
    platforms: ["Google"],
    format,
    body,
    title,
    desc: partial.visurl || "",
    cta,
    goal: goalRes.goal,
    goalWhy: goalRes.why,
    link,
    landing,
    utm: {},
    hook: (title || body.split("\n")[0] || "").slice(0, 160),
    offers: detectOffers(combined),
    angles: combined ? detectAngles(combined) : [],
    media,
    thumb,
    badges,
    libraryUrl: partial.libraryUrl || `https://adstransparency.google.com/advertiser/${partial.pageId}/creative/${partial.id}`,
    advertiserUrl: partial.advertiserUrl || `https://adstransparency.google.com/advertiser/${partial.pageId}`,
    youtube,
    preview: partial.preview || "",
    image: partial.image || "",
    videoId: partial.videoId || "",
    domain: partial.domain || "",
    enriched: Boolean(partial.enriched),
  };
}

export function normalizeGoogleItem(
  item: { kind?: string; c?: Record<string, unknown> } | Record<string, unknown>,
  region = "",
): NormalizedAd {
  const wrapper = item as { kind?: string; c?: Record<string, unknown> };
  const c = (wrapper.c ?? item) as Record<string, unknown>;
  const detail = wrapper.kind === "detail";
  const advId = String(c["1"] ?? "");
  const id = String(c["2"] ?? "");
  const fmtNum = Number(detail ? (c["8"] ?? c["4"]) : (c["4"] ?? c["8"]));

  const times = Object.keys(c)
    .map((k) => parseGTime(c[k]))
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);

  let first = parseGTime(c["6"]);
  let last = parseGTime(c["7"]);
  if (detail) {
    last = parseGTime(c["4"]) || last;
    first = first || (times.length > 1 ? times[0] : null);
  }
  if (!first && times.length > 1) first = times[0];
  if (!last && times.length > 0) last = times[times.length - 1];

  const refs = extractGooglePreviewRefs(detail ? c["5"] || c : c["3"] || c);
  const domain = typeof c["14"] === "string" && c["14"].includes(".") ? c["14"].toLowerCase() : "";
  const reg = region && region !== "anywhere" ? `?region=${encodeURIComponent(region)}` : "";

  return finalizeGoogleAd({
    id,
    pageId: advId,
    pageName: typeof c["12"] === "string" && c["12"] ? c["12"] : "",
    first,
    last,
    format: G_FORMAT_MAP[fmtNum] || (refs.videoId ? "Video" : refs.image ? "Image" : "Text"),
    domain,
    image: refs.image,
    preview: refs.preview,
    videoId: refs.videoId,
    libraryUrl: `https://adstransparency.google.com/advertiser/${advId}/creative/${id}${reg}`,
    advertiserUrl: `https://adstransparency.google.com/advertiser/${advId}${reg}`,
    enriched: false,
  });
}

function readVarint(buf: Uint8Array, idx: number): [number, number] {
  let res = 0;
  let shift = 0;
  while (idx < buf.length) {
    const b = buf[idx++];
    res += (b & 0x7f) * 2 ** shift;
    if (!(b & 0x80)) return [res, idx];
    shift += 7;
  }
  throw new Error("Truncated varint");
}

function* iterProtoFields(buf: Uint8Array): Generator<[number, number, Uint8Array | number | null]> {
  let i = 0;
  while (i < buf.length) {
    let key: number;
    [key, i] = readVarint(buf, i);
    const field = Math.floor(key / 8);
    const wire = key & 7;
    if (wire === 0) {
      let v: number;
      [v, i] = readVarint(buf, i);
      yield [field, wire, v];
    } else if (wire === 2) {
      let len: number;
      [len, i] = readVarint(buf, i);
      if (i + len > buf.length) throw new Error("Truncated length");
      yield [field, wire, buf.subarray(i, i + len)];
      i += len;
    } else if (wire === 5) {
      yield [field, wire, null];
      i += 4;
    } else if (wire === 1) {
      yield [field, wire, null];
      i += 8;
    } else {
      throw new Error(`Unsupported wire type ${wire}`);
    }
  }
}

export function decodeProtoNamedFields(bytes: Uint8Array): Record<string, string> {
  const dec = new TextDecoder();
  const out: Record<string, string> = {};
  for (const [f, w, v] of iterProtoFields(bytes)) {
    if (f !== 9 || w !== 2 || !(v instanceof Uint8Array)) continue;
    let name = "";
    let text = "";
    for (const [f2, w2, v2] of iterProtoFields(v)) {
      if (w2 !== 2 || !(v2 instanceof Uint8Array)) continue;
      if (f2 === 1) name = dec.decode(v2);
      else if (f2 === 2) {
        for (const [f3, w3, v3] of iterProtoFields(v2)) {
          if (f3 === 1 && w3 === 2 && v3 instanceof Uint8Array) {
            text = dec.decode(v3);
            break;
          }
        }
      }
    }
    if (name && text) {
      if (out[name] && name === "headline") out[name] += " | " + text;
      else if (!out[name]) out[name] = text;
    }
  }
  return out;
}

export function parseGooglePreviewScript(body: string): {
  headline?: string;
  description?: string;
  visurl?: string;
  cta?: string;
  simgad?: string;
  videoId?: string;
} {
  const text = String(body || "")
    .replace(/\\+x([0-9a-fA-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\+u([0-9a-fA-F]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
  const out: Record<string, string> = {};

  const copy = text.match(
    /data-p="%\.@\.\[1,\[&quot;(.*?)&quot;,&quot;(.*?)&quot;,&quot;(.*?)&quot;/,
  );
  if (copy) {
    if (copy[1]) out.headline = unescapeEntities(copy[1]);
    if (copy[2]) out.description = unescapeEntities(copy[2]);
    if (copy[3]) out.visurl = unescapeEntities(copy[3]);
  }
  const simgad = text.match(/simgad\/(\d+)/);
  if (simgad) out.simgad = simgad[1];

  const keyMap: Record<string, string> = {
    video_id: "videoId",
    headline: "headline",
    description: "description",
    body: "description",
    button_label: "cta",
    call_to_action: "cta",
    display_url: "visurl",
    visible_url: "visurl",
  };
  const kvRegex = /['"]([a-z_]+)['"]\s*:\s*['"]([^'"]{1,500})['"]/g;
  let m: RegExpExecArray | null;
  while ((m = kvRegex.exec(text)) !== null) {
    const mapped = keyMap[m[1]];
    if (mapped && !out[mapped]) out[mapped] = unescapeEntities(m[2]);
  }
  if (!out.videoId) {
    const yt = text.match(/(?:ytimg\.com\/vi\/|youtube\.com\/(?:embed\/|watch\?v=))([\w-]{11})/);
    if (yt) out.videoId = yt[1];
  }
  return out;
}
