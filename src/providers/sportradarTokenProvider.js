import { chromium } from "playwright";

const TARGET_URL = "https://www.iddaa.com/program/canli/futbol";
const TOKEN_REFRESH_MS = 20 * 60 * 1000;
const TOKEN_EXPIRY_SKEW_MS = 2 * 60 * 1000;
const CAPTURE_TIMEOUT_MS = 30000;

let cachedToken = null;
let tokenUsableUntil = 0;
let refreshPromise = null;
let tokenMeta = null;
let activeBrowser = null;
let activeContext = null;
let activePage = null;
const capturedTimelineResponses = new Map();

function parseTokenExpiry(token) {
  const match = String(token).match(/(?:^|~)exp=(\d+)/);
  return match ? Number(match[1]) * 1000 : null;
}

export function getSportradarTokenStatus() {
  return {
    cached: Boolean(cachedToken && Date.now() < tokenUsableUntil),
    browserSessionReady: Boolean(activeContext),
    bri: tokenMeta?.bri ?? null,
    tokenLength: cachedToken?.length ?? 0,
    expiresAt: tokenMeta?.expiresAt ?? null,
    refreshAt: tokenMeta?.refreshAt ?? null,
    capturedAt: tokenMeta?.capturedAt ?? null
  };
}

export async function getSportradarToken() {
  if (cachedToken && Date.now() < tokenUsableUntil && activeContext) return cachedToken;
  return refreshToken();
}

export async function refreshToken() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    console.log("[TOKEN] Yeni Sportradar tarayıcı oturumu açılıyor.");
    let browser;
    let keepBrowser = false;

    try {
      // Headless mod İddaa'nın widget isteğini üretmedi. Varsayılan pencere ekran dışında açılır.
      const headless = process.env.SPORTRADAR_HEADLESS === "1";
      browser = await chromium.launch({
        headless,
        args: headless ? [] : ["--window-position=-32000,-32000", "--window-size=1440,1000"]
      });

      const context = await browser.newContext({
        locale: "tr-TR",
        timezoneId: "Europe/Istanbul",
        viewport: { width: 1440, height: 1000 },
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
      });
      const page = await context.newPage();

      await page.addInitScript(() => {
        Object.defineProperty(navigator, "webdriver", { get: () => undefined });
        Object.defineProperty(navigator, "languages", { get: () => ["tr-TR", "tr", "en-US", "en"] });
        Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3, 4, 5] });
        window.chrome = window.chrome || { runtime: {} };
      });

      let captured = null;
      let resolveCapture;
      const capturePromise = new Promise(resolve => { resolveCapture = resolve; });
      const timer = setTimeout(() => resolveCapture(null), CAPTURE_TIMEOUT_MS);

      page.on("request", request => {
        if (captured) return;
        try {
          const url = new URL(request.url());
          const match = url.pathname.match(/\/match_timelinedelta\/(\d+)/i);
          const token = url.searchParams.get("T");
          if (match && token) {
            captured = { token, bri: match[1], expiresAt: parseTokenExpiry(token) };
            resolveCapture(captured);
          }
        } catch { /* Geçersiz URL'yi atla. */ }
      });

      // Yalnızca tarayıcının kendi başarılı yanıtını yakala; token veya çerez kaydetme.
      page.on("response", async response => {
        try {
          const url = new URL(response.url());
          const match = url.pathname.match(/\/match_timelinedelta\/(\d+)/i);
          if (!match || response.status() !== 200) return;
          const bri = match[1];
          if (capturedTimelineResponses.has(bri)) return;
          const json = await response.json();
          const doc = json?.doc?.[0];
          const events = doc?.data?.events;
          if (doc?.event !== "match_timelinedelta" || !Array.isArray(events)) return;
          capturedTimelineResponses.set(bri, {
            bri,
            matchId: new URL(page.url()).searchParams.get("d") || null,
            json,
            eventCount: events.length,
            capturedAt: new Date().toISOString()
          });
          console.log("[TIMELINE RESPONSE] Tarayıcı yanıtı yakalandı:", JSON.stringify({
            bri, status: response.status(), events: events.length
          }));
        } catch (error) {
          console.warn("[TIMELINE RESPONSE] Yanıt okunamadı:", error.message);
        }
      });

      await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1500);

      const plus = page.locator("span.o_all__fRvUM").first();
      await plus.waitFor({ state: "visible", timeout: 30000 });
      await plus.scrollIntoViewIfNeeded();
      await plus.click({ timeout: 15000 });

      await page.waitForFunction(() => {
        const el = document.querySelector("span.o_all__fRvUM");
        return Boolean(el && el.className.includes("!bg-[#F3E300]"));
      }, { timeout: 10000 }).catch(() => {});

      const result = await capturePromise;
      clearTimeout(timer);
      if (!result?.token) {
        throw new Error("Maç oran kontrolüne tıklandı ancak match_timelinedelta token'ı yakalanamadı.");
      }

      // Token isteği request aşamasında yakalanır; sayfadan ayrılmadan önce
      // aynı isteğin JSON response gövdesinin de okunmasını bekle.
      const responseDeadline = Date.now() + 15000;
      while (!capturedTimelineResponses.has(result.bri) && Date.now() < responseDeadline) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!capturedTimelineResponses.has(result.bri)) {
        throw new Error("Token yakalandı ancak ilk timeline response gövdesi okunamadı.");
      }

      const initialScore = await readMatchScore(page);
      if (initialScore) {
        const initialCapture = capturedTimelineResponses.get(result.bri);
        if (initialCapture) initialCapture.score = initialScore;
      }

      const now = Date.now();
      const hardExpiry = result.expiresAt
        ? result.expiresAt - TOKEN_EXPIRY_SKEW_MS
        : now + TOKEN_REFRESH_MS;
      tokenUsableUntil = Math.min(now + TOKEN_REFRESH_MS, hardExpiry);
      if (tokenUsableUntil <= now) throw new Error("Yakalanan token'ın süresi dolmuş.");

      if (activeBrowser) await activeBrowser.close().catch(() => {});
      activeBrowser = browser;
      activeContext = context;
      activePage = page;
      keepBrowser = true;
      cachedToken = result.token;
      tokenMeta = {
        bri: result.bri,
        expiresAt: result.expiresAt ? new Date(result.expiresAt).toISOString() : null,
        refreshAt: new Date(tokenUsableUntil).toISOString(),
        capturedAt: new Date(now).toISOString()
      };

      console.log("[TOKEN] Oturum hazır:", JSON.stringify({
        bri: tokenMeta.bri,
        tokenLength: cachedToken.length,
        expiresAt: tokenMeta.expiresAt,
        refreshAt: tokenMeta.refreshAt,
        browserSessionReady: true
      }));
      return cachedToken;
    } finally {
      if (browser && !keepBrowser) await browser.close().catch(() => {});
    }
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

// Token yakalanırken açılan sayfanın kendi ağ katmanından gelen yanıtları bekle.
export async function waitForCapturedTimelineResponses(timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (capturedTimelineResponses.size) return [...capturedTimelineResponses.values()];
    if (!activePage) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return [...capturedTimelineResponses.values()];
}

export function drainCapturedTimelineResponses() {
  const rows = [...capturedTimelineResponses.values()];
  capturedTimelineResponses.clear();
  return rows;
}

export async function triggerTimelineCapture() {
  if (!activePage) throw new Error("Sportradar tarayıcı sayfası hazır değil.");
  const plus = activePage.locator("span.o_all__fRvUM").first();
  await plus.waitFor({ state: "visible", timeout: 15000 });
  await plus.scrollIntoViewIfNeeded();
  await plus.click({ timeout: 10000 });
  return true;
}

/**
 * Canlı futbol listesindeki maçları sırayla açar, gerçek tarayıcı yanıtını
 * yakalar ve her maçtan sonra listeye geri döner. Sayfa sanal kaydırma
 * kullandığı için her turda DOM yeniden sorgulanır.
 */
const MATCH_ROW_SELECTOR = '[data-comp="match-group-item"]';
const DETAIL_SCORE_SELECTOR = ".sr-matchstatus__default-bottom .sr-matchstatus-components__result-count";

async function readMatchScore(page) {
  const detailScore = page.locator(DETAIL_SCORE_SELECTOR);
  await detailScore.first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  const detailValues = (await detailScore.allTextContents().catch(() => []))
    .map(value => value.trim());
  if (detailValues.length >= 2 && detailValues.slice(0, 2).every(value => /^\d{1,2}$/.test(value))) {
    return detailValues[0] + "-" + detailValues[1];
  }

  const rowValues = await page.locator('[data-comp="match-group-item"] .i_sw__bJBXP > span > i')
    .allTextContents().catch(() => []);
  const normalized = rowValues.map(value => value.trim());
  if (normalized.length >= 2 && normalized.slice(0, 2).every(value => /^\d{1,2}$/.test(value))) {
    return normalized[0] + "-" + normalized[1];
  }
  return null;
}

async function waitForMatchList(page, timeoutMs = 30000) {
  try {
    await page.waitForSelector(MATCH_ROW_SELECTOR, {
      state: "visible",
      timeout: Math.min(timeoutMs, 12000)
    });
    return MATCH_ROW_SELECTOR;
  } catch (firstError) {
    const diagnostic = await page.evaluate(selector => ({
      url: location.href,
      title: document.title,
      readyState: document.readyState,
      rowCount: document.querySelectorAll(selector).length,
      oddsCounterCount: document.querySelectorAll("span.o_all__fRvUM").length,
      bodyStart: (document.body?.innerText || "").slice(0, 240)
    }), MATCH_ROW_SELECTOR).catch(() => ({
      url: page.url(),
      title: null,
      readyState: null,
      rowCount: null,
      oddsCounterCount: null,
      bodyStart: null
    }));

    console.warn("[TIMELINE SELECTOR] İlk bekleme başarısız; liste yeniden açılıyor:", JSON.stringify({
      selector: MATCH_ROW_SELECTOR,
      ...diagnostic,
      firstError: firstError.message
    }));

    try {
      await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
      await page.waitForSelector(MATCH_ROW_SELECTOR, {
        state: "visible",
        timeout: Math.max(5000, timeoutMs - 12000)
      });
      console.log("[TIMELINE SELECTOR] Liste yeniden yükleme sonrası bulundu:", JSON.stringify({
        selector: MATCH_ROW_SELECTOR,
        url: page.url()
      }));
      return MATCH_ROW_SELECTOR;
    } catch (retryError) {
      const finalDiagnostic = await page.evaluate(selector => ({
        url: location.href,
        title: document.title,
        readyState: document.readyState,
        rowCount: document.querySelectorAll(selector).length,
        oddsCounterCount: document.querySelectorAll("span.o_all__fRvUM").length,
        bodyStart: (document.body?.innerText || "").slice(0, 240)
      }), MATCH_ROW_SELECTOR).catch(() => ({ url: page.url() }));
      const error = new Error("Maç listesi seçicisi bulunamadı; yeniden yükleme de başarısız. " +
        JSON.stringify(finalDiagnostic) + " | " + retryError.message);
      error.kind = "selector";
      error.selector = MATCH_ROW_SELECTOR;
      error.cause = retryError;
      throw error;
    }
  }
}

export async function captureLiveTimelineResponses(options = {}) {
  drainCapturedTimelineResponses();
  await getSportradarToken();
  if (!activePage) throw new Error("Sportradar tarayıcı sayfası hazır değil.");

  const page = activePage;
  const maxMatches = Math.min(Math.max(Number(options.maxMatches) || 100, 1), 500);
  const maxScrolls = Math.min(Math.max(Number(options.maxScrolls) || 30, 1), 100);
  const responseTimeoutMs = Math.min(Math.max(Number(options.responseTimeoutMs) || 12000, 3000), 30000);
  const scrollDelayMs = Math.min(Math.max(Number(options.scrollDelayMs) || 900, 300), 5000);
  const attempted = new Set();
  const failed = [];
  const captures = [];
  const seenBris = new Set();
  let scrolls = 0;

  const addCaptures = rows => {
    for (const row of rows) {
      const bri = String(row.bri || "");
      if (!bri || seenBris.has(bri)) continue;
      seenBris.add(bri);
      captures.push(row);
      console.log("[TIMELINE SCAN] Yanıt eklendi:", JSON.stringify({
        bri, matchId: row.matchId || null, events: row.eventCount
      }));
    }
  };

  // Token üretimi sırasında ilk maç zaten açılmış olabilir.
  addCaptures(drainCapturedTimelineResponses());

  const current = new URL(page.url());
  if (current.searchParams.has("d") || current.pathname !== new URL(TARGET_URL).pathname) {
    await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  }
  await waitForMatchList(page, 30000);
  await page.waitForTimeout(700);

  const pageMatchCount = await page.evaluate(() => {
    const text = document.body.innerText || "";
    const match = text.match(/Futbol\s*\((\d+)\)/i);
    return match ? Number(match[1]) : null;
  });

  while (attempted.size < maxMatches) {
    const rows = page.locator('[data-comp="match-group-item"]');
    const rowCount = await rows.count();
    let target = null;

    for (let i = 0; i < rowCount; i++) {
      const row = rows.nth(i);
      const counter = row.locator("span.o_all__fRvUM").first();
      if (await counter.count() === 0) continue;

      const info = await row.evaluate(el => {
        const lines = (el.innerText || "").split(/\n+/).map(x => x.trim()).filter(Boolean);
        const fingerprint = lines.length >= 3
          ? lines.slice(1, 3).join("|").toLocaleLowerCase("tr-TR")
          : null;
        return {
          fingerprint,
          home: lines[1] || null,
          away: lines[2] || null,
          counter: el.querySelector("span.o_all__fRvUM")?.textContent?.trim() || null
        };
      });

      if (info.fingerprint && !attempted.has(info.fingerprint)) {
        target = { counter, info, index: i };
        break;
      }
    }

    if (!target) {
      if (scrolls >= maxScrolls) break;
      const before = await page.evaluate(() => window.scrollY);
      await page.evaluate(() => window.scrollBy(0, Math.round(window.innerHeight * 0.75)));
      await page.waitForTimeout(scrollDelayMs);
      const after = await page.evaluate(() => window.scrollY);
      scrolls++;
      if (after <= before) break;
      continue;
    }

    attempted.add(target.info.fingerprint);
    console.log("[TIMELINE SCAN] Maç açılıyor:", JSON.stringify({
      index: target.index, home: target.info.home, away: target.info.away
    }));

    let opened = false;
    try {
      drainCapturedTimelineResponses();
      const responsePromise = page.waitForResponse(
        response => /match_timelinedelta\/\d+/i.test(response.url()) && response.status() === 200,
        { timeout: responseTimeoutMs }
      );
      await target.counter.scrollIntoViewIfNeeded();
      await target.counter.click({ timeout: 10000 });
      opened = true;

      const response = await responsePromise;
      let batch = await waitForCapturedTimelineResponses(5000);
      batch = drainCapturedTimelineResponses();

      if (!batch.length) {
        const json = await response.json();
        const doc = json?.doc?.[0];
        const events = doc?.data?.events;
        const bri = new URL(response.url()).pathname.match(/match_timelinedelta\/(\d+)/i)?.[1];
        if (doc?.event === "match_timelinedelta" && Array.isArray(events) && bri) {
          batch = [{
            bri,
            matchId: new URL(page.url()).searchParams.get("d") || null,
            json,
            eventCount: events.length,
            capturedAt: new Date().toISOString()
          }];
        }
      }
      const score = await readMatchScore(page);
      if (score) batch = batch.map(row => ({ ...row, score }));
      addCaptures(batch);
    } catch (error) {
      const failure = {
        ...target.info,
        kind: "fetch",
        error: error.message,
        url: page.url()
      };
      failed.push(failure);
      console.error("[TIMELINE FETCH HATA] Maç:", target.info.home + " - " + target.info.away, JSON.stringify({
        home: target.info.home,
        away: target.info.away,
        selector: MATCH_ROW_SELECTOR,
        url: page.url(),
        error: error.message
      }));
    }

    // Sayaç tıklaması maç detayına yönlendirir; sonraki maç için listeye dön.
    if (opened || new URL(page.url()).searchParams.has("d")) {
      try {
        await page.goBack({ waitUntil: "domcontentloaded", timeout: 30000 });
      } catch {
        await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
      }
      await waitForMatchList(page, 30000);
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(Math.min(Math.max(Number(options.clickDelayMs) || 800, 0), 5000));
  }

  return {
    captures,
    attemptedMatches: attempted.size,
    failed,
    pageMatchCount,
    scrolls,
    source: "playwright-browser-response"
  };
}

// Bu eski taşıma yolu yalnızca teşhis amaçlıdır; gerçek timeline toplama bunu kullanmaz.
export async function fetchSportradarTimeline(bri) {
  await getSportradarToken();
  if (!activePage) throw new Error("Sportradar tarayıcı oturumu hazır değil.");

  const url = "https://lmt.fn.sportradar.com/common/tr/Etc:UTC/gismo/match_timelinedelta/" +
    encodeURIComponent(String(bri)) + "?T=" + encodeURIComponent(cachedToken);

  const result = await activePage.evaluate(async targetUrl => {
    try {
      const response = await fetch(targetUrl, {
        method: "GET",
        credentials: "include",
        headers: { Accept: "application/json, text/plain, */*" }
      });
      return { status: response.status, body: await response.text() };
    } catch (error) {
      return { status: 0, body: "", error: error.message };
    }
  }, url);

  let body = null;
  try { body = JSON.parse(result.body); } catch {}
  const providerError = body?.doc?.[0]?.data;
  if (result.status < 200 || result.status >= 300 ||
      body?.doc?.[0]?.event === "exception" ||
      providerError?.code === 403 || /unauthorized/i.test(providerError?.message || "")) {
    const error = new Error("Sportradar timeline erişimi reddedildi: HTTP " +
      result.status + " / " + (providerError?.message || result.error || "beklenmeyen yanıt"));
    error.status = providerError?.code || result.status;
    throw error;
  }
  return body;
}

export async function closeSportradarSession() {
  if (activeBrowser) await activeBrowser.close().catch(() => {});
  activeBrowser = null;
  activeContext = null;
  activePage = null;
  cachedToken = null;
  tokenUsableUntil = 0;
  tokenMeta = null;
  capturedTimelineResponses.clear();
}
