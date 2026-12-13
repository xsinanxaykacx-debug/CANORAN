import { chromium } from "playwright";

const browser = await chromium.launch({
  headless: process.env.SPORTRADAR_HEADLESS === "1",
  args: process.env.SPORTRADAR_HEADLESS === "1" ? [] : ["--window-position=-32000,-32000", "--window-size=1440,1000"]
});
try {
  const context = await browser.newContext({ locale: "tr-TR", timezoneId: "Europe/Istanbul", viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto("https://www.iddaa.com/program/canli/futbol", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);

  const initial = await page.evaluate(() => {
    const spans = [...document.querySelectorAll("span.o_all__fRvUM")];
    const describe = el => {
      const r = el.getBoundingClientRect();
      return { tag: el.tagName, cls: String(el.className || "").slice(0, 180), id: el.id || null,
        data: [...el.attributes].filter(a => a.name.startsWith("data-")).reduce((o,a)=>(o[a.name]=a.value,o),{}),
        text: (el.innerText || el.textContent || "").trim().slice(0,100),
        rect: {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)},
        scroll: {top:el.scrollTop,height:el.scrollHeight,client:el.clientHeight} };
    };
    const first = spans[0];
    const ancestors = [];
    let p = first;
    for (let i=0; p && i<8; i++,p=p.parentElement) ancestors.push(describe(p));
    const scrollables = [...document.querySelectorAll("*")].filter(el => el.scrollHeight > el.clientHeight + 80 && el.clientHeight > 100)
      .map(el => ({...describe(el), overflow:getComputedStyle(el).overflowY}))
      .sort((a,b)=>(b.scroll.height-b.scroll.client)-(a.scroll.height-a.scroll.client)).slice(0,20);
    return { title:document.title, url:location.href, spanCount:spans.length,
      spans:spans.slice(0,15).map(describe), ancestors, scrollables,
      document:{height:document.documentElement.scrollHeight,bodyHeight:document.body.scrollHeight,innerHeight}
    };
  });
  console.log("[INITIAL]", JSON.stringify(initial));

  const scrollProbe = await page.evaluate(async () => {
    const spans = [...document.querySelectorAll("span.o_all__fRvUM")];
    const first = spans[0];
    let candidate = first;
    while (candidate && candidate.scrollHeight <= candidate.clientHeight + 80) candidate = candidate.parentElement;
    if (!candidate) candidate = document.scrollingElement;
    const before = {count:spans.length, top:candidate.scrollTop, height:candidate.scrollHeight, client:candidate.clientHeight};
    candidate.scrollTop = Math.min(candidate.scrollTop + Math.max(300,candidate.clientHeight*0.8), candidate.scrollHeight);
    await new Promise(r=>setTimeout(r,1800));
    const afterSpans = [...document.querySelectorAll("span.o_all__fRvUM")];
    return {before, after:{count:afterSpans.length,top:candidate.scrollTop,height:candidate.scrollHeight,client:candidate.clientHeight},
      sample:afterSpans.slice(0,10).map(el=>({text:(el.textContent||"").trim(),cls:String(el.className||"").slice(0,100),
        parent:el.parentElement?.outerHTML?.slice(0,500)}))};
  });
  console.log("[SCROLL_PROBE]", JSON.stringify(scrollProbe));
} finally {
  await browser.close();
}
