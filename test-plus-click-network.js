import { chromium } from "playwright";
import fs from "node:fs/promises";

const TARGET_URL = "https://www.iddaa.com/program/canli/futbol";
const requests = [];
const responses = [];
const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ locale: "tr-TR", timezoneId: "Europe/Istanbul" });
const page = await context.newPage();

function metadata(raw) {
  try {
    const u = new URL(raw);
    const token = u.searchParams.get("T") || "";
    const exp = token.match(/(?:^|~)exp=(\d+)/)?.[1];
    return {
      host: u.hostname,
      path: u.pathname,
      bri: u.pathname.match(/match_timelinedelta\/(\d+)/i)?.[1] || null,
      tokenPresent: !!token,
      tokenLength: token.length,
      expiresAt: exp ? new Date(Number(exp) * 1000).toISOString() : null,
      queryNames: [...u.searchParams.keys()]
    };
  } catch { return null; }
}

page.on("request", req => {
  const url = req.url();
  const m = metadata(url);
  if (/sportradar|timeline|match_timelinedelta/i.test(url) || m?.tokenPresent) {
    requests.push({ at: new Date().toISOString(), method: req.method(), ...m });
    console.log("[NETWORK_REQUEST]", JSON.stringify(requests.at(-1)));
  }
});
page.on("response", res => {
  const url = res.url();
  const m = metadata(url);
  if (/sportradar|timeline|match_timelinedelta/i.test(url) || m?.tokenPresent) {
    responses.push({ status: res.status(), ...m });
    console.log("[NETWORK_RESPONSE]", JSON.stringify(responses.at(-1)));
  }
});

let navigationStatus = null;
try {
  const response = await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  navigationStatus = response?.status() ?? null;
  await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => {});
} catch (e) {
  console.log("[NAV_ERROR]", e.message);
}

const spans = page.locator("span.o_all__fRvUM");
await spans.first().waitFor({ state: "visible", timeout: 30000 }).catch(() => {});
const count = await spans.count();
console.log("[SPAN_COUNT]", count, "[PAGE]", page.url());

let clicked = false;
let activated = false;
if (count) {
  const target = spans.first();
  const before = await target.evaluate(el => ({
    html: el.outerHTML,
    text: el.textContent?.trim(),
    parent: el.parentElement?.outerHTML?.slice(0, 1800)
  }));
  console.log("[BEFORE]", JSON.stringify(before));
  const requestStart = requests.length;
  try {
    await target.scrollIntoViewIfNeeded();
    await target.click({ timeout: 10000 });
    clicked = true;
    await page.waitForFunction(() => {
      const el = document.querySelector("span.o_all__fRvUM");
      return !!el && /!bg-\[\#F3E300\]/.test(el.className);
    }, { timeout: 10000 });
    activated = true;
  } catch (e) {
    console.log("[CLICK_OR_ACTIVE_CHECK]", e.message.split("\\n")[0]);
  }
  const after = await target.evaluate(el => ({
    html: el.outerHTML,
    text: el.textContent?.trim(),
    parent: el.parentElement?.outerHTML?.slice(0, 1800)
  })).catch(() => null);
  console.log("[AFTER]", JSON.stringify(after));
  console.log("[CLICK_RESULT]", JSON.stringify({ clicked, activated, newRelevantRequests: requests.slice(requestStart) }));
} else {
  console.log("[NO_SPAN] span.o_all__fRvUM sayfada bulunamadı; debug DOM kaydediliyor.");
}

await page.waitForTimeout(25000);
const result = {
  capturedAt: new Date().toISOString(),
  target: TARGET_URL,
  navigationStatus,
  pageTitle: await page.title().catch(() => null),
  pageUrl: page.url(),
  spanCount: count,
  clicked,
  activated,
  relevantRequestCount: requests.length,
  requests,
  responses
};
await fs.mkdir(new URL("../data/", import.meta.url), { recursive: true });
await fs.writeFile(new URL("../data/plus-click-network-test.json", import.meta.url), JSON.stringify(result, null, 2));
console.log("[FINAL]", JSON.stringify({
  spanCount: count, clicked, activated,
  relevantRequestCount: requests.length,
  output: "data/plus-click-network-test.json",
  rawTokenSaved: false
}, null, 2));
await browser.close();
