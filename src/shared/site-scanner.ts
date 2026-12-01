import type { SiteAuditResult } from "./types.ts";

/**
 * Self-contained page scanner injected via chrome.scripting.executeScript (world: "MAIN").
 * Must stay free of external imports because Chrome serializes the function body verbatim.
 */
export function scanCurrentWebsiteInMain(): SiteAuditResult {
  const uniq = (arr: string[]) => [...new Set(arr.filter(Boolean))];
  const getMeta = (sel: string) =>
    document.querySelector(sel)?.getAttribute("content")?.trim() || "";

  let brand =
    getMeta('meta[property="og:site_name"]') ||
    getMeta('meta[name="application-name"]') ||
    getMeta('meta[name="apple-mobile-web-app-title"]') ||
    "";
  if (!brand) {
    const parts = (document.title || "").split(/\s[|\-–:•·]\s/);
    brand = (parts[parts.length - 1] || parts[0] || "").trim();
    if (brand.length > 40) brand = parts[0].trim();
  }

  const resources = performance.getEntriesByType("resource").map((e) => e.name);
  const html = document.documentElement.outerHTML;
  const text = html + "\n" + resources.join("\n");
  const findAll = (re: RegExp) => uniq([...text.matchAll(re)].map((m) => m[1]));

  const win = window as unknown as Record<string, unknown> & {
    _fbq?: { instance?: { pixelsByID?: Record<string, unknown> } };
    dataLayer?: Array<Record<string, unknown> & { event?: string; 0?: string; 1?: string }>;
    Shopify?: { theme?: { name?: string } };
    __NEXT_DATA__?: unknown;
  };

  let pixels = uniq([
    ...findAll(/fbq\(\s*['"]init['"]\s*,\s*['"]?(\d{10,20})/g),
    ...findAll(/facebook\.com\/tr\/?\?[^"'\s]*?\bid=(\d{10,20})/g),
    ...findAll(/connect\.facebook\.net\/signals\/config\/(\d{10,20})/g),
  ]);
  try {
    const byId = win._fbq?.instance?.pixelsByID;
    if (byId) pixels = uniq([...pixels, ...Object.keys(byId)]);
  } catch {
    // ignore
  }

  const fbEvents: Record<string, number> = {};
  const ga4Events: Record<string, number> = {};
  let gConv = 0;
  let gRemarketing = 0;

  for (const u of resources) {
    try {
      if (/facebook\.com\/tr\b/.test(u)) {
        const ev = new URL(u).searchParams.get("ev");
        if (ev) fbEvents[ev] = (fbEvents[ev] || 0) + 1;
      }
      if (/\/g\/collect\?/.test(u)) {
        const en = new URL(u).searchParams.get("en");
        if (en) ga4Events[en] = (ga4Events[en] || 0) + 1;
      }
      if (/googleadservices\.com\/pagead\/conversion\/|google\.[a-z.]+\/pagead\/1p-conversion\//.test(u)) {
        gConv++;
      }
      if (/viewthroughconversion|1p-user-list|googleads\.g\.doubleclick\.net\/pagead/.test(u)) {
        gRemarketing++;
      }
    } catch {
      // ignore malformed URL
    }
  }

  const gAds = findAll(/\b(AW-\d{6,12})\b/g);
  const ga4 = findAll(/\b(G-[A-Z0-9]{6,12})\b/g);
  const gtm = findAll(/\b(GTM-[A-Z0-9]{5,9})\b/g);

  const dl = new Set<string>();
  try {
    for (const x of win.dataLayer || []) {
      if (!x) continue;
      if (typeof x.event === "string" && !/^gtm\./.test(x.event)) dl.add(x.event);
      if (x[0] === "event" && typeof x[1] === "string") dl.add(x[1]);
    }
  } catch {
    // ignore
  }

  let sgtm = "";
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => {
    try {
      const u = new URL(s.src);
      if (
        /(gtm\.js|gtag\/js)\?id=/.test(u.pathname + u.search) &&
        !/googletagmanager\.com|google-analytics\.com|google\.com$/.test(u.hostname)
      ) {
        sgtm = u.hostname;
      }
    } catch {
      // ignore
    }
  });

  const TECH_SIGNATURES: Array<[string, string, RegExp, (() => boolean)?]> = [
    ["Platform", "Shopify", /cdn\.shopify\.com|myshopify\.com/i, () => Boolean(win.Shopify)],
    ["Platform", "WooCommerce", /woocommerce/i],
    ["Platform", "Magento", /mage\/cookies|Magento_/i],
    ["Platform", "WordPress", /wp-content|wp-includes/i],
    ["Platform", "Webflow", /webflow\.(com|io)|data-wf-site/i],
    ["Platform", "Next.js", /\/_next\/static/i, () => Boolean(win.__NEXT_DATA__)],
    ["Platform", "Wix", /static\.wixstatic\.com|wix\.com/i],
    ["Checkout & Payments", "GoKwik", /gokwik/i],
    ["Checkout & Payments", "Shopflo", /shopflo/i],
    ["Checkout & Payments", "Razorpay Magic Checkout", /magic-checkout|magic_checkout|razorpay.*magic/i],
    ["Checkout & Payments", "Razorpay", /razorpay/i],
    ["Checkout & Payments", "Shiprocket / Fastrr", /fastrr|shiprocket/i],
    ["Checkout & Payments", "Cashfree", /cashfree/i],
    ["Checkout & Payments", "Stripe", /js\.stripe\.com/i],
    ["Retention & CRM", "Klaviyo", /klaviyo/i],
    ["Retention & CRM", "WebEngage", /webengage/i],
    ["Retention & CRM", "MoEngage", /moengage/i],
    ["Retention & CRM", "CleverTap", /clevertap/i],
    ["Retention & CRM", "Omnisend", /omnisend/i],
    ["WhatsApp & Chat", "BiteSpeed", /bitespeed/i],
    ["WhatsApp & Chat", "Interakt", /interakt/i],
    ["WhatsApp & Chat", "WATI", /wati\.io/i],
    ["WhatsApp & Chat", "Gorgias", /gorgias/i],
    ["WhatsApp & Chat", "Intercom", /intercom(cdn)?\.(io|com)/i],
    ["WhatsApp & Chat", "Freshchat", /freshchat|wchat\.freshchat/i],
    ["Reviews", "Judge.me", /judge\.me/i],
    ["Reviews", "Yotpo", /yotpo/i],
    ["Reviews", "Loox", /loox\.io/i],
    ["Reviews", "Trustpilot", /trustpilot/i],
    ["Other Ad Pixels", "TikTok", /analytics\.tiktok\.com|ttq\.load/i],
    ["Other Ad Pixels", "Snapchat", /sc-static\.net\/scevent/i],
    ["Other Ad Pixels", "Pinterest", /pintrk|s\.pinimg\.com\/ct/i],
    ["Other Ad Pixels", "LinkedIn", /snap\.licdn\.com|_linkedin_partner_id/i],
    ["Other Ad Pixels", "Microsoft Ads", /bat\.bing\.com/i],
    ["Analytics & CRO", "Microsoft Clarity", /clarity\.ms/i],
    ["Analytics & CRO", "Hotjar", /hotjar/i],
    ["Analytics & CRO", "Mixpanel", /mixpanel/i],
    ["Analytics & CRO", "Stape (Server GTM)", /stape\.io/i],
    ["Analytics & CRO", "Elevar", /elevar/i],
  ];

  const tech: Record<string, string[]> = {};
  let hasRazorMagic = false;
  for (const [cat, name, re, extraCheck] of TECH_SIGNATURES) {
    let hit = false;
    try {
      hit = re.test(text) || Boolean(extraCheck && extraCheck());
    } catch {
      hit = false;
    }
    if (!hit) continue;
    if (name === "Razorpay Magic Checkout") hasRazorMagic = true;
    if (name === "Razorpay" && hasRazorMagic) continue;
    tech[cat] = tech[cat] || [];
    tech[cat].push(name);
  }

  let theme = "";
  try {
    theme = win.Shopify?.theme?.name || "";
  } catch {
    theme = "";
  }

  const bodyText = (document.body?.innerText || "").slice(0, 150_000);
  const offerRe =
    /\d{1,2}\s?%\s*(off|discount|cashback)|flat\s*(₹|rs\.?|inr|\$)?\s?\d+|buy\s*\d+\s*get\s*\d+|\bbogo\b|free\s*(shipping|delivery|gift)|use\s*code|coupon|\bsale\b|cash\s*on\s*delivery|\bcod\b|extra\s*\d+\s?%/i;
  const offers = uniq(
    bodyText
      .split(/\n+/)
      .map((l) => l.trim().replace(/\s+/g, " "))
      .filter((l) => l.length > 5 && l.length < 130 && offerRe.test(l)),
  ).slice(0, 8);

  const codes = uniq(
    [...bodyText.matchAll(/\b(?:code|coupon)\s*[:\-]?\s*["'“]?([A-Z][A-Z0-9]{3,14})\b/gi)]
      .map((m) => m[1])
      .filter((c) => /[A-Z]/.test(c) && c === c.toUpperCase()),
  ).slice(0, 6);

  const ignoredSlugs =
    /^(sharer|share|sharer\.php|dialog|plugins|tr|login|privacy|policies|help|watch|events|groups|hashtag|explore|p|reel|reels|stories|accounts|intent|ads|business|legal)$/i;
  const fb: string[] = [];
  const ig: string[] = [];

  document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
    let u: URL;
    try {
      u = new URL(a.href);
    } catch {
      return;
    }
    const host = u.hostname.replace(/^www\.|^m\.|^web\./, "");
    const seg = u.pathname.split("/").filter(Boolean)[0] || "";
    if (!seg || ignoredSlugs.test(seg)) return;
    if (host === "facebook.com" || host === "fb.com") {
      if (seg === "profile.php") {
        const id = u.searchParams.get("id");
        if (id) fb.push(`profile.php?id=${id}`);
      } else if (seg === "pages") {
        fb.push(u.pathname.split("/").filter(Boolean).slice(1).join("/"));
      } else {
        fb.push(seg);
      }
    }
    if (host === "instagram.com") ig.push(seg);
  });

  return {
    host: location.hostname.replace(/^www\./, ""),
    brand,
    pixels,
    gAds,
    ga4,
    gtm,
    fbEvents,
    ga4Events,
    gConv,
    gRemarketing,
    dl: [...dl].slice(0, 40),
    sgtm,
    tech,
    theme,
    offers,
    codes,
    fb: uniq(fb).slice(0, 4),
    ig: uniq(ig).slice(0, 3),
  };
}
