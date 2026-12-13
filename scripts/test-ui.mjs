import { chromium } from "playwright";
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
await page.goto("http://127.0.0.1:3000/",{waitUntil:"networkidle",timeout:20000});
await page.waitForTimeout(1800);
const out=await page.evaluate(()=>({title:document.title,heading:document.querySelector("h1")?.textContent,cards:document.querySelectorAll(".match-card").length,stats:[...document.querySelectorAll(".stats strong")].map(x=>x.textContent),api:document.querySelector(".top-actions i")?.textContent}));
console.log(JSON.stringify({out,errors},null,2));
await browser.close();