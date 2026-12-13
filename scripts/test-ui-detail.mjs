import { chromium } from "playwright";
const b=await chromium.launch({headless:true});const p=await b.newPage();const errors=[];p.on("pageerror",e=>errors.push(e.message));
await p.goto("http://127.0.0.1:3000/",{waitUntil:"networkidle"});await p.waitForSelector(".match-card");
await p.locator(".match-card").first().click();await p.waitForTimeout(1200);
const timeline=await p.locator("#timelineContent").innerText();
await p.locator('[data-panel="oddsPanel"]').click();await p.waitForTimeout(500);
const odds=await p.locator("#oddsContent").innerText();
console.log(JSON.stringify({modalVisible:await p.locator("#modal").isVisible(),timelinePreview:timeline.slice(0,180),oddsPreview:odds.slice(0,180),errors},null,2));await b.close();