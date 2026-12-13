import { chromium } from "playwright";
import fs from "node:fs/promises";

const TARGET_URL = "https://www.iddaa.com/program/canli/futbol";
const report = { capturedAt: new Date().toISOString(), requests: [], responses: [] };
const safeHeaderNames = new Set(["accept", "accept-language", "content-type", "origin", "referer", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "user-agent"]);

function urlMeta(raw) {
  try {
    const u = new URL(raw);
    const token = u.searchParams.get("T") || "";
    const expPart = token.split("exp=")[1] || "";
    const exp = expPart.split("~")[0].replace(/[^0-9].*$/, "");
    const marker = "match_timelinedelta/";
    const pos = u.pathname.indexOf(marker);
    const bri = pos >= 0 ? u.pathname.slice(pos + marker.length).split("/")[0] : null;
    return { host: u.hostname, path: u.pathname, bri, tokenPresent: Boolean(token), tokenLength: token.length, expiresAt: exp ? new Date(Number(exp) * 1000).toISOString() : null };
  } catch { return null; }
}

const browser = await chromium.launch({ headless: false });
try {
  const context = await browser.newContext({ locale: "tr-TR", timezoneId: "Europe/Istanbul" });
  const page = await context.newPage();

  page.on("request", async req => {
    const meta = urlMeta(req.url());
    if (!meta?.bri) return;
    const all = await req.allHeaders().catch(() => ({}));
    const headers = Object.fromEntries(Object.entries(all).filter(([name]) => safeHeaderNames.has(name.toLowerCase())));
    report.requests.push({ method: req.method(), ...meta, headers });
    console.log("[TIMELINE_REQUEST]", JSON.stringify(report.requests.at(-1)));
  });

  page.on("response", async res => {
    const meta = urlMeta(res.url());
    if (!meta?.bri) return;
    const summary = { status: res.status(), ...meta };
    try {
      const body = await res.json();
      const doc = body?.doc?.[0];
      const data = doc?.data;
      summary.bodyShape = {
        topLevelKeys: Object.keys(body || {}),
        docCount: Array.isArray(body?.doc) ? body.doc.length : null,
        event: doc?.event ?? null,
        dataKeys: data && typeof data === "object" ? Object.keys(data) : [],
        eventCount: Array.isArray(data?.events) ? data.events.length : null,
        providerErrorCode: data?.code ?? null,
        providerErrorMessage: data?.message ?? null
      };
    } catch (error) { summary.bodyReadError = error.message; }
    report.responses.push(summary);
    console.log("[TIMELINE_RESPONSE]", JSON.stringify(summary));
  });

  const nav = await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const plus = page.locator("span.o_all__fRvUM").first();
  await plus.waitFor({ state: "visible", timeout: 30000 });
  await plus.scrollIntoViewIfNeeded();
  await plus.click({ timeout: 15000 });
  await page.waitForFunction(() => {
    const el = document.querySelector("span.o_all__fRvUM");
    return Boolean(el && el.className.includes("!bg-[#F3E300]"));
  }, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(20000);

  report.navigationStatus = nav?.status() ?? null;
  report.spanCount = await page.locator("span.o_all__fRvUM").count();
  report.pageUrl = page.url();
  await fs.writeFile(new URL("../data/timeline-browser-request-diagnostic.json", import.meta.url), JSON.stringify(report, null, 2), "utf8");
  console.log("[DONE]", JSON.stringify({ requestCount: report.requests.length, responseCount: report.responses.length, output: "data/timeline-browser-request-diagnostic.json", sensitiveHeadersSaved: false, rawTokenSaved: false, cookiesSaved: false }));
} finally { await browser.close(); }
