import { chromium } from "playwright";

const TARGET = "https://www.iddaa.com/program/canli/futbol";
const matches = new Map();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  locale: "tr-TR",
  timezoneId: "Europe/Istanbul"
});

page.on("request", request => {
  const raw = request.url();
  if (!/match_timelinedelta/i.test(raw)) return;
  try {
    const url = new URL(raw);
    const token = url.searchParams.get("T") || "";
    if (!token) return;
    const bri = url.pathname.split("/").filter(Boolean).at(-1) || null;
    const exp = Number((token.match(/(?:^|~)exp=(\d+)/) || [])[1] || 0);
    matches.set(bri + "|" + exp, {
      bri,
      expiresAt: exp ? new Date(exp * 1000).toISOString() : null,
      tokenLength: token.length,
      tokenCaptured: true
    });
  } catch {}
});

let navigation = { status: null, error: null };
try {
  const response = await page.goto(TARGET, { waitUntil: "domcontentloaded", timeout: 45000 });
  navigation.status = response?.status() ?? null;
} catch (error) {
  navigation.error = error.message;
}

await page.waitForTimeout(25000);
const result = {
  target: TARGET,
  navigation,
  pageTitle: await page.title().catch(() => null),
  pageUrl: page.url(),
  tokenRequests: matches.size,
  samples: [...matches.values()].slice(0, 10)
};
console.log(JSON.stringify(result, null, 2));
await browser.close();

if (matches.size === 0) process.exitCode = 2;
