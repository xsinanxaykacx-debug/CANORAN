import { chromium } from "playwright";
const browser=await chromium.launch({headless:process.env.SPORTRADAR_HEADLESS==="1",args:process.env.SPORTRADAR_HEADLESS==="1"?[]:["--window-position=-32000,-32000","--window-size=1440,1000"]});
try {
 const page=await (await browser.newContext({locale:"tr-TR",timezoneId:"Europe/Istanbul",viewport:{width:1440,height:1000}})).newPage();
 await page.goto("https://www.iddaa.com/program/canli/futbol",{waitUntil:"domcontentloaded",timeout:60000});
 await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(1500);
 const before=await page.evaluate(()=>({url:location.href,rows:document.querySelectorAll('[data-comp="match-group-item"]').length,spans:document.querySelectorAll('span.o_all__fRvUM').length,body:(document.body.innerText||"").slice(0,2500)}));
 const first=page.locator('[data-comp="match-group-item"] span.o_all__fRvUM').first();
 await first.scrollIntoViewIfNeeded(); await first.click({timeout:10000});
 await page.waitForTimeout(2500);
 const after=await page.evaluate(()=>({url:location.href,rows:document.querySelectorAll('[data-comp="match-group-item"]').length,spans:document.querySelectorAll('span.o_all__fRvUM').length,active:document.querySelectorAll('span.o_all__fRvUM[class*="!bg-"]').length,
  rowTexts:[...document.querySelectorAll('[data-comp="match-group-item"]')].slice(0,8).map(x=>(x.innerText||"").trim().slice(0,220)),
  spanTexts:[...document.querySelectorAll('span.o_all__fRvUM')].slice(0,20).map(x=>x.textContent.trim()),
  body:(document.body.innerText||"").slice(0,3500)}));
 console.log("[BEFORE]",JSON.stringify(before)); console.log("[AFTER]",JSON.stringify(after));
} finally {await browser.close();}
