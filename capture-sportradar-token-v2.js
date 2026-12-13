import { chromium } from "playwright";
import fs from "node:fs/promises";

const TARGET_URL = "https://www.iddaa.com/program/canli/futbol";
const OUT = new URL("../data/", import.meta.url);
const captured = new Map();

function inspectTimelineUrl(raw) {
  const url = new URL(raw);
  const relevant = /sportradar|timeline|match_timelinedelta/i.test(url.hostname + url.pathname)
    || url.searchParams.has("T");
  if (!relevant) return null;
  const token = url.searchParams.get("T") || "";
  const expMatch = token.match(/(?:^|~)exp=(\d+)/);
  const exp = expMatch ? Number(expMatch[1]) : null;
  const bri = url.pathname.match(/match_timelinedelta\/(\d+)/i)?.[1] || null;
  return {
    host: url.hostname,
    path: url.pathname,
    bri,
    expiresAt: exp ? new Date(exp * 1000).toISOString() : null,
    tokenLength: token.length,
    tokenPresent: Boolean(token),
    queryParameterNames: [...url.searchParams.keys()]
  };
}

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({
  locale: "tr-TR",
  timezoneId: "Europe/Istanbul"
});
const page = await context.newPage();

page.on("request", request => {
  const sample = inspectTimelineUrl(request.url());
  if (!sample) return;
  captured.set(sample.bri + "|" + sample.expiresAt, sample);
  console.log("[YAKALANDI]", JSON.stringify(sample));
});

let navigation = { status: null, error: null };
try {
  const response = await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  navigation.status = response?.status() ?? null;
} catch (error) {
  navigation.error = error.message;
}

console.log("[PLAYWRIGHT] Sayfa açıldı:", page.url());
console.log("[PLAYWRIGHT] Diğer oranları açan + kontrolü aranıyor...");

let clicked = false;
const countSpans = page.locator("span.o_all__fRvUM");
const spanCount = await countSpans.count().catch(() => 0);
console.log("[SAYAÇ_SPAN]", spanCount);

if (spanCount) {
  const ancestorInfo = await countSpans.first().evaluate(span => {
    const rows = [];
    let node = span;
    for (let i = 0; node && i < 7; i++, node = node.parentElement) {
      rows.push({
        level: i,
        tag: node.tagName,
        className: String(node.className || "").slice(0, 240),
        role: node.getAttribute("role"),
        text: (node.innerText || "").trim().slice(0, 100),
        hasSvg: Boolean(node.querySelector("svg")),
        svgCount: node.querySelectorAll("svg").length
      });
    }
    return rows;
  }).catch(error => [{ error: error.message }]);
  console.log("[SAYAÇ_ATA_ZİNCİRİ]", JSON.stringify(ancestorInfo));
  const detail = await countSpans.first().evaluate(span => {
    const parent = span.parentElement;
    const siblings = parent ? [...parent.children].map(el => ({
      tag: el.tagName,
      className: String(el.className || "").slice(0, 180),
      text: (el.innerText || "").trim().slice(0, 80),
      html: el.outerHTML.slice(0, 500)
    })) : [];
    return {
      spanHtml: span.outerHTML,
      spanStyle: {
        cursor: getComputedStyle(span).cursor,
        beforeContent: getComputedStyle(span, "::before").content,
        afterContent: getComputedStyle(span, "::after").content
      },
      parentHtml: parent?.outerHTML.slice(0, 2500) || null,
      siblings
    };
  }).catch(error => ({ error: error.message }));
  console.log("[SAYAÇ_DOM_DETAY]", JSON.stringify(detail));

  const target = await countSpans.first().evaluateHandle(span => {
    let node = span.parentElement;
    let best = null;
    for (let i = 0; node && i < 6; i++, node = node.parentElement) {
      if (node.querySelector("svg")) best = node;
    }
    return best;
  }).catch(() => null);

  if (target) {
    try {
      const targetLocator = page.locator("span.o_all__fRvUM").first().locator("xpath=..");
      const clickable = targetLocator.locator("xpath=..").filter({ has: page.locator("svg") });
      const clickCount = await clickable.count().catch(() => 0);
      if (clickCount) {
        await clickable.first().click({ timeout: 5000 });
        clicked = true;
        console.log("[TIKLANDI] Sayaç span'inin SVG içeren üst kapsayıcısı");
      }
    } catch (error) {
      console.log("[+_TIKLAMA_HATASI]", error.message.split("\\n")[0]);
    }
    await target.dispose().catch(() => {});
  }
}

if (!clicked) {
  console.log("[MANUEL] + kontrolünü veya canlı maç adını açık Chromium penceresinde tıkla.");
}
console.log("[BEKLEME] 120 saniye boyunca açılan oran panelini ve varsa maç detayını kullan; istekler kaydedilecek.");
await page.waitForTimeout(120000);

const result = {
  capturedAt: new Date().toISOString(),
  target: TARGET_URL,
  navigation,
  pageTitle: await page.title().catch(() => null),
  pageUrl: page.url(),
  clickedAutomatically: clicked,
  timelineRequestCount: captured.size,
  requests: [...captured.values()]
};

await fs.mkdir(new URL("../data/", import.meta.url), { recursive: true });
await fs.writeFile(new URL("../data/sportradar-token-sample.json", import.meta.url), JSON.stringify(result, null, 2));
if (!captured.size) {
  const html = await page.content().catch(() => "");
  await fs.writeFile(new URL("../data/iddaa-page-debug.html", import.meta.url), html);
}
console.log("[SONUÇ]", JSON.stringify({
  timelineRequestCount: result.timelineRequestCount,
  output: "data/sportradar-token-sample.json",
  tokenValuesWritten: false,
  debugHtmlWritten: !captured.size
}, null, 2));

await browser.close();
if (!captured.size) process.exitCode = 2;
